import sys
from pathlib import Path

# Locate the main project folder
PROJECT_ROOT = Path(__file__).resolve().parent.parent

# Connect the SHA256 folder
SHA256_FOLDER = PROJECT_ROOT / "SHA256"
sys.path.insert(0, str(SHA256_FOLDER))

# Import existing modules
from hashing import generate_file_hash
from blockchain import Blockchain


class DocumentStorage:

    def __init__(self):
        self.blockchain = Blockchain()

        # Store registered document IDs and their original hashes
        self.registered_documents = {}

    # Register a document
    def register_document(self, file_path):

        file_path = Path(file_path)

        # Generate SHA-256 hash
        document_hash = generate_file_hash(file_path)

        # Add the document hash to the blockchain
        self.blockchain.add_block(document_hash)

        # Store document name and original hash
        document_id = file_path.name
        self.registered_documents[document_id] = document_hash

        print("\nDocument registered successfully!")
        print("Document:", document_id)
        print("SHA-256 Hash:", document_hash)
        print("Blockchain Valid:", self.blockchain.is_chain_valid())