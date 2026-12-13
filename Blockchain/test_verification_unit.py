import unittest
import tempfile
from pathlib import Path

from document_storage import DocumentStorage
from verification import DocumentVerification


class TestDocumentVerification(unittest.TestCase):

    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()

        self.original_file = Path(self.temp_dir.name) / "certificate.txt"
        self.modified_file = Path(self.temp_dir.name) / "modified.txt"

        self.original_file.write_text("Original certificate", encoding="utf-8")
        self.modified_file.write_text("Modified certificate", encoding="utf-8")

        self.storage = DocumentStorage()
        self.storage.register_document(self.original_file)

        self.verification = DocumentVerification(self.storage)

    def tearDown(self):
        self.temp_dir.cleanup()

    # Test 1: Original document should match
    def test_match(self):
        result = self.verification.verify_document(
            "certificate.txt",
            self.original_file
        )
        self.assertEqual(result, "MATCH")

    # Test 2: Modified document should mismatch
    def test_mismatch(self):
        result = self.verification.verify_document(
            "certificate.txt",
            self.modified_file
        )
        self.assertEqual(result, "MISMATCH")

    # Test 3: Unregistered document should not be found
    def test_not_found(self):
        result = self.verification.verify_document(
            "unknown.txt",
            self.original_file
        )
        self.assertEqual(result, "NOT FOUND")


if __name__ == "__main__":
    unittest.main()