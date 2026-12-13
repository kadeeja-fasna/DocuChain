import unittest
import hashlib
import tempfile
from pathlib import Path

from hashing import generate_file_hash


class TestSHA256(unittest.TestCase):

    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.file_path = Path(self.temp_dir.name) / "sample.txt"
        self.modified_file_path = Path(self.temp_dir.name) / "modified.txt"

        self.file_path.write_text("Original certificate", encoding="utf-8")
        self.modified_file_path.write_text("Modified certificate", encoding="utf-8")

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_file_hash(self):
        result = generate_file_hash(self.file_path)

        expected_hash = hashlib.sha256(
            self.file_path.read_bytes()
        ).hexdigest()

        self.assertEqual(result, expected_hash)

    def test_modified_file_hash(self):
        original = generate_file_hash(self.file_path)
        modified = generate_file_hash(self.modified_file_path)

        self.assertNotEqual(original, modified)

    def test_missing_file(self):
        missing_file = Path(self.temp_dir.name) / "missing.txt"

        with self.assertRaises(FileNotFoundError):
            generate_file_hash(missing_file)

    def test_same_file_same_hash(self):
        first_hash = generate_file_hash(self.file_path)
        second_hash = generate_file_hash(self.file_path)

        self.assertEqual(first_hash, second_hash)


if __name__ == "__main__":
    unittest.main()