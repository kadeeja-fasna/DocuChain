import tempfile
from pathlib import Path

from document_storage import DocumentStorage
from verification import DocumentVerification


with tempfile.TemporaryDirectory() as temp_dir:

    # Create temporary test documents
    temp_path = Path(temp_dir)

    original_file = temp_path / "certificate.txt"
    modified_file = temp_path / "modified.txt"

    original_file.write_text("Original certificate", encoding="utf-8")
    modified_file.write_text("Modified certificate", encoding="utf-8")

    # Create storage and verification objects
    storage = DocumentStorage()
    verification = DocumentVerification(storage)

    # Register the original document
    print("\n--- DOCUMENT REGISTRATION ---")
    storage.register_document(original_file)

    # Test 1: Verify the original document
    print("\n--- TEST 1: ORIGINAL DOCUMENT ---")
    result = verification.verify_document(
        "certificate.txt",
        original_file
    )
    print("Verification Result:", result)

    # Test 2: Verify a modified document
    print("\n--- TEST 2: MODIFIED DOCUMENT ---")
    result = verification.verify_document(
        "certificate.txt",
        modified_file
    )
    print("Verification Result:", result)

    # Test 3: Verify an unregistered document
    print("\n--- TEST 3: UNREGISTERED DOCUMENT ---")
    result = verification.verify_document(
        "unknown.txt",
        original_file
    )
    print("Verification Result:", result)