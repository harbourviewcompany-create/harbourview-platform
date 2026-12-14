#!/usr/bin/env python3
"""Bounded, local-only tar capture and conservative PG17 cold archive checks."""
import os, sys, tarfile
from pathlib import PurePosixPath
LIMIT = 2 * 1024**3

def capture(src, dest, limit=LIMIT):
    created = False
    try:
        with open(dest, 'xb') as out:
            created = True
            total = 0
            while True:
                chunk = src.read(min(65536, limit-total+1))
                if not chunk: break
                total += len(chunk)
                if total > limit: raise ValueError('archive_size_limit')
                out.write(chunk)
            if not total: raise ValueError('archive_empty')
            out.flush(); os.fsync(out.fileno())
    except BaseException:
        if created: os.unlink(dest)
        raise

def validate(path, limit=LIMIT):
    size = os.stat(path).st_size
    if size < 1024 or size > limit or size % 512: raise ValueError('archive_size')
    with open(path, 'rb') as f:
        f.seek(-1024, 2)
        if f.read() != bytes(1024): raise ValueError('tar_end_marker')
    seen = {}; version = None
    with tarfile.open(path, 'r:') as tar:
        for m in tar:
            raw = m.name
            if raw.startswith('/') or '\\' in raw or '..' in raw.split('/') or any(ord(c)<32 for c in raw): raise ValueError('archive_path')
            name = str(PurePosixPath(raw))
            if name in seen: raise ValueError('archive_duplicate')
            if not (m.isdir() or m.isreg()) or m.issparse(): raise ValueError('archive_type')
            if m.mode & 0o7000: raise ValueError('archive_mode')
            if name in ('postmaster.pid','backup_label','recovery.signal','standby.signal') or name.startswith('pg_tblspc/'): raise ValueError('archive_not_self_contained')
            if name == '.' and not m.isdir(): raise ValueError('archive_root')
            seen[name] = 'dir' if m.isdir() else 'file'
            if m.isreg():
                if m.offset_data + m.size > size-1024: raise ValueError('archive_truncated')
                if name == 'PG_VERSION':
                    if m.size > 16: raise ValueError('archive_version')
                    version = tar.extractfile(m).read().strip()
    if version != b'17': raise ValueError('archive_version')
    for name in ('PG_VERSION','global/pg_control'):
        if seen.get(name) != 'file': raise ValueError('archive_missing_file')
    for name in ('base','global','pg_wal','pg_xact','pg_tblspc'):
        if seen.get(name) != 'dir': raise ValueError('archive_missing_directory')
    for name in seen:
        for parent in PurePosixPath(name).parents:
            if str(parent) in seen and seen[str(parent)] != 'dir': raise ValueError('archive_file_parent')

if __name__ == '__main__':
    os.umask(0o077)
    try:
        if len(sys.argv) != 3: raise ValueError('arguments')
        if sys.argv[1] == 'capture': capture(sys.stdin.buffer, sys.argv[2])
        elif sys.argv[1] == 'verify': validate(sys.argv[2])
        else: raise ValueError('arguments')
    except (OSError, ValueError, tarfile.TarError):
        print('HV002_COLD_ARCHIVE_REJECTED', file=sys.stderr); sys.exit(1)
