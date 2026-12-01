"""Remove hidden metadata (location, camera, date, editing history, comments) from the photos in assets/.

    python strip_metadata.py             strip every photo in assets/ in place
    python strip_metadata.py --check     only report; exit code 1 if any photo still has metadata
    python strip_metadata.py --pre-push  used by the git pre-push hook (.githooks/pre-push)

Handles JPEG, PNG and WebP using only the standard library, so nothing needs installing.
What stays: the image itself, its colour profile, and (PNG) its pixel density.

Rotation: phones often store "rotate this photo" as metadata instead of rotating the pixels.
Removing that would make the photo display sideways, so such photos are refused and listed:
re-export them from a photo editor (which bakes the rotation in) and run this again.
"""
import os
import struct
import subprocess
import sys

ASSETS = 'assets'
EXTS = {'.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp'}


class NeedsReexport(Exception):
    pass


# ---------- JPEG ----------

def _exif_orientation(app1):
    """Orientation tag (0x0112) from an Exif APP1 payload, or 1 if absent."""
    if not app1.startswith(b'Exif\0\0'):
        return 1
    t = app1[6:]
    if len(t) < 8:
        return 1
    e = '<' if t[:2] == b'II' else '>'
    ifd = struct.unpack(e + 'I', t[4:8])[0]
    if ifd + 2 > len(t):
        return 1
    for k in range(struct.unpack(e + 'H', t[ifd:ifd + 2])[0]):
        p = ifd + 2 + 12 * k
        if p + 12 > len(t):
            break
        tag, typ = struct.unpack(e + 'HH', t[p:p + 4])
        if tag == 0x0112:
            return struct.unpack(e + 'H', t[p + 8:p + 10])[0]
    return 1


def strip_jpeg(data):
    if data[:2] != b'\xff\xd8':
        raise ValueError('not a JPEG')
    out, removed, i = [data[:2]], [], 2
    while i < len(data):
        if data[i] != 0xFF:
            raise ValueError('corrupt JPEG segment at byte %d' % i)
        m = data[i + 1]
        if m == 0xFF:                       # padding
            i += 1
            continue
        if m in (0xD8, 0x01) or 0xD0 <= m <= 0xD7:   # markers with no length
            out.append(data[i:i + 2]); i += 2
            continue
        if m == 0xDA:                       # start of scan: the rest is image data
            out.append(data[i:])
            break
        n = struct.unpack('>H', data[i + 2:i + 4])[0]
        seg, payload = data[i:i + 2 + n], data[i + 4:i + 2 + n]
        i += 2 + n
        keep = True
        if 0xE0 <= m <= 0xEF or m == 0xFE:  # APP0-APP15 and comments
            keep = ((m == 0xE0 and payload.startswith(b'JFIF\0')) or          # basic header
                    (m == 0xE2 and payload.startswith(b'ICC_PROFILE\0')) or   # colour profile
                    (m == 0xEE and payload.startswith(b'Adobe')))             # needed to decode some colours
            if m == 0xE1 and _exif_orientation(payload) not in (1, 0):
                raise NeedsReexport('rotation is stored as metadata')
        if keep:
            out.append(seg)
        else:
            removed.append('COM' if m == 0xFE else 'APP%d %s' % (m - 0xE0, payload[:12].split(b'\0')[0].decode('latin-1')))
    return b''.join(out), removed


# ---------- PNG ----------

PNG_KEEP = {b'IHDR', b'PLTE', b'IDAT', b'IEND', b'tRNS', b'gAMA', b'cHRM', b'sRGB', b'iCCP',
            b'sBIT', b'pHYs', b'bKGD', b'hIST', b'sPLT', b'acTL', b'fcTL', b'fdAT'}


def strip_png(data):
    sig = b'\x89PNG\r\n\x1a\n'
    if data[:8] != sig:
        raise ValueError('not a PNG')
    out, removed, i = [sig], [], 8
    while i < len(data):
        n = struct.unpack('>I', data[i:i + 4])[0]
        kind = data[i + 4:i + 8]
        chunk = data[i:i + 12 + n]
        i += 12 + n
        if kind == b'eXIf' and _exif_orientation(b'Exif\0\0' + chunk[8:8 + n]) not in (1, 0):
            raise NeedsReexport('rotation is stored as metadata')
        if kind in PNG_KEEP or kind[0:1].isupper():   # critical chunks are always kept
            out.append(chunk)
        else:
            removed.append(kind.decode('latin-1'))
    return b''.join(out), removed


# ---------- WebP ----------

def strip_webp(data):
    if data[:4] != b'RIFF' or data[8:12] != b'WEBP':
        raise ValueError('not a WebP')
    out, removed, i, vp8x = [], [], 12, None
    while i < len(data):
        kind, n = data[i:i + 4], struct.unpack('<I', data[i + 4:i + 8])[0]
        chunk = data[i:i + 8 + n + (n & 1)]
        i += 8 + n + (n & 1)
        if kind == b'EXIF' and _exif_orientation(b'Exif\0\0' + chunk[8:8 + n].removeprefix(b'Exif\0\0')) not in (1, 0):
            raise NeedsReexport('rotation is stored as metadata')
        if kind in (b'EXIF', b'XMP '):
            removed.append(kind.decode().strip())
            continue
        if kind == b'VP8X':
            vp8x = len(out)
        out.append(chunk)
    if vp8x is not None and removed:        # clear the "has Exif / has XMP" flags
        c = bytearray(out[vp8x]); c[8] &= ~0x0C & 0xFF; out[vp8x] = bytes(c)
    body = b'WEBP' + b''.join(out)
    return b'RIFF' + struct.pack('<I', len(body)) + body, removed


STRIP = {'jpeg': strip_jpeg, 'png': strip_png, 'webp': strip_webp}


def kind_of(path):
    return EXTS.get(os.path.splitext(path)[1].lower())


def inspect(path, data):
    """(cleaned bytes, list of removed items). Raises NeedsReexport / ValueError."""
    return STRIP[kind_of(path)](data)


def photos():
    for root, _, files in os.walk(ASSETS):
        for f in sorted(files):
            p = os.path.join(root, f).replace('\\', '/')
            if kind_of(p):
                yield p
            elif os.path.splitext(f)[1].lower() in ('.heic', '.heif', '.tif', '.tiff', '.gif'):
                print('  ! %s: format not handled; export it as JPEG, PNG or WebP' % p)


def run(check_only):
    dirty, refused = 0, 0
    for p in photos():
        with open(p, 'rb') as fh:
            data = fh.read()
        try:
            clean, removed = inspect(p, data)
        except NeedsReexport as err:
            print('  ! %s: %s. Re-export it with the rotation applied.' % (p, err)); refused += 1
            continue
        except ValueError as err:
            print('  ! %s: %s' % (p, err)); refused += 1
            continue
        if not removed:
            print('  ok %s' % p)
            continue
        dirty += 1
        if check_only:
            print('  metadata in %s: %s' % (p, ', '.join(removed)))
        else:
            with open(p, 'wb') as fh:
                fh.write(clean)
            print('  stripped %s: %s (%d -> %d bytes)' % (p, ', '.join(removed), len(data), len(clean)))
    return dirty, refused


# ---------- pre-push check ----------

ZERO = '0' * 40


def git(*args):
    return subprocess.run(('git',) + args, capture_output=True, check=True).stdout


def pre_push():
    """Block the push if any photo in any commit being pushed still has metadata.
    Checking every commit (not just the latest) matters: once pushed, older versions stay public in the history."""
    bad = {}
    for line in sys.stdin.read().splitlines():
        local_ref, local_sha, remote_ref, remote_sha = line.split()
        if local_sha == ZERO:               # deleting a branch
            continue
        rng = [local_sha, '--not', '--remotes'] if remote_sha == ZERO else ['%s..%s' % (remote_sha, local_sha)]
        for c in git('rev-list', *rng).decode().split():
            for p in git('diff-tree', '--no-commit-id', '-r', '--name-only', '--root', '--diff-filter=AM', c, '--', ASSETS).decode().split('\n'):
                if not p or not kind_of(p):
                    continue
                try:
                    _, removed = inspect(p, git('cat-file', 'blob', '%s:%s' % (c, p)))
                except NeedsReexport as err:
                    removed = [str(err)]
                except ValueError:
                    continue
                if removed:
                    bad.setdefault(p, set()).add(c[:7])
    if not bad:
        return 0
    print('\nPush blocked: these photos still contain metadata (e.g. location, camera, date):')
    for p, commits in sorted(bad.items()):
        print('  %s  (in commit %s)' % (p, ', '.join(sorted(commits))))
    print('\nStripping the photos in assets/ now:')
    run(check_only=False)
    print('\nNext: put the cleaned photos into the commit that added them, then push again.')
    print('If that is your latest commit:  git add assets  then  git commit --amend --no-edit')
    print('(A separate new commit is not enough: the earlier version with metadata would still be pushed and stay public.)')
    return 1


if __name__ == '__main__':
    os.chdir(os.path.dirname(os.path.abspath(__file__)))   # work from the repo root, wherever it's run from
    if '--pre-push' in sys.argv:
        sys.exit(pre_push())
    check = '--check' in sys.argv
    print('Checking photos in %s/:' % ASSETS if check else 'Stripping metadata from photos in %s/:' % ASSETS)
    dirty, refused = run(check)
    sys.exit(1 if refused or (check and dirty) else 0)
