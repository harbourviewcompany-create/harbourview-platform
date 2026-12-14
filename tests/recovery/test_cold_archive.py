import io, tarfile, tempfile, unittest
from pathlib import Path
from cold_archive import capture, validate

class TestArchive(unittest.TestCase):
    def setUp(self): self.tmp=tempfile.TemporaryDirectory();self.p=Path(self.tmp.name)/'cluster.tar'
    def tearDown(self): self.tmp.cleanup()
    def make(self,extra=None,version=b'17\n',missing=None):
        with tarfile.open(self.p,'w') as t:
            for name in ['.','base','global','pg_wal','pg_xact','pg_tblspc']:
                if name==missing: continue
                m=tarfile.TarInfo(name);m.type=tarfile.DIRTYPE;m.mode=0o700;t.addfile(m)
            for name,data in [('PG_VERSION',version),('global/pg_control',b'fixture')]:
                if name==missing: continue
                m=tarfile.TarInfo(name);m.size=len(data);t.addfile(m,io.BytesIO(data))
            if extra:
                m=tarfile.TarInfo(extra[0]);m.type=extra[1];m.linkname='../../outside';t.addfile(m,io.BytesIO(b''))
    def test_valid_fixture(self): self.make();validate(self.p)
    def test_bad_version(self): self.make(version=b'16');self.assertRaises(ValueError,validate,self.p)
    def test_missing_control(self): self.make(missing='global/pg_control');self.assertRaises(ValueError,validate,self.p)
    def test_missing_wal(self): self.make(missing='pg_wal');self.assertRaises(ValueError,validate,self.p)
    def test_absolute_path(self): self.make(('/outside',tarfile.REGTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_traversal(self): self.make(('base/../../outside',tarfile.REGTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_symlink(self): self.make(('pg_wal/link',tarfile.SYMTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_hardlink(self): self.make(('base/link',tarfile.LNKTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_device(self): self.make(('base/dev',tarfile.CHRTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_tablespace(self): self.make(('pg_tblspc/123',tarfile.DIRTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_running_marker(self): self.make(('postmaster.pid',tarfile.REGTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_backup_label(self): self.make(('backup_label',tarfile.REGTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_duplicate(self): self.make(('./PG_VERSION',tarfile.REGTYPE));self.assertRaises(ValueError,validate,self.p)
    def test_truncated(self): self.make();self.p.write_bytes(self.p.read_bytes()[:1537]);self.assertRaises(ValueError,validate,self.p)
    def test_exact_bound(self): capture(io.BytesIO(b'a'*16),self.p,16);self.assertEqual(self.p.stat().st_size,16)
    def test_overflow(self): self.assertRaises(ValueError,capture,io.BytesIO(b'a'*17),self.p,16);self.assertFalse(self.p.exists())
    def test_empty(self): self.assertRaises(ValueError,capture,io.BytesIO(),self.p,16);self.assertFalse(self.p.exists())
    def test_existing_file_preserved(self): self.p.write_bytes(b'keep');self.assertRaises(FileExistsError,capture,io.BytesIO(b'a'),self.p,16);self.assertEqual(self.p.read_bytes(),b'keep')
    def test_interruption(self):
        class Bad:
            def read(self,n): raise OSError('interrupted')
        self.assertRaises(OSError,capture,Bad(),self.p,16);self.assertFalse(self.p.exists())
