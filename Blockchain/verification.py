import sys
from pathlib import Path

# Locate the main project folder
PROJECT_ROOT = Path(__file__).resolve().parent.parent

# Connect the SHA256 folder
SHA256_FOLDER = PROJECT_ROOT / "SHA256"
sys.path.insert(0, str(SHA256_FOLDER))

# Import existing modules
from hashing import generate_file_hash


class DocumentVerification:

    def __init__(self, document_storage):
        self.document_storage = document_storage

    # Verify a submitted document
    def verify_document(self, document_id, file_path):

        # Check whether the document is registered
        if document_id not in self.document_storage.registered_documents:
            return "NOT FOUND"

        # Generate the hash of the submitted document
        submitted_hash = generate_file_hash(file_path)

        # Retrieve the original registered hash
        original_hash = self.document_storage.registered_documents[document_id]

        # Compare both hashes
        if submitted_hash == original_hash:
            return "MATCH"

        else:
            return "MISMATCH"