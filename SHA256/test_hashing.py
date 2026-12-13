import tempfile
from pathlib import Path

from hashing import generate_file_hash

# Create a temporary sample document
with tempfile.TemporaryDirectory() as temp_dir:

    file_path = Path(temp_dir) / "sample.txt"
    file_path.write_text("This is a sample certificate.", encoding="utf-8")

    # Generate SHA-256 hash
    result = generate_file_hash(file_path)

    # Display the result
    print("Document Name:", file_path.name)
    print("SHA-256 Hash:", result)