# DocuChain – SHA-256 Hashing Module

## 1. Introduction

This module generates SHA-256 cryptographic hashes for uploaded documents in the DocuChain system.

It helps detect whether a document has been modified after its original registration.

## 2. Technology Used

- Python
- hashlib library
- unittest library

## 3. Main Function

The module contains the following function:

`generate_file_hash(file_path)`

It accepts a document's file path and returns its SHA-256 hash as a 64-character hexadecimal string.

The function:
- Opens documents in binary mode.
- Reads files in chunks of 4096 bytes.
- Generates a SHA-256 hash.
- Handles missing files and file-reading errors.

## 4. Usage

Import the function into another Python file:

`from hashing import generate_file_hash`

Generate a document hash:

```python
file_path = "path/to/document.pdf"

document_hash = generate_file_hash(file_path)

print(document_hash)
```

The specified file path must point to an existing document.

## 5. Integration with Django

Person 2 can import the hashing function into the Django backend:

`from hashing import generate_file_hash`

After receiving and temporarily storing an uploaded document, Django can call:

`document_hash = generate_file_hash(uploaded_file_path)`

The returned hash can then be stored in the database and recorded in the blockchain.

## 6. Error Handling

The module handles:

- FileNotFoundError – when the specified document does not exist.
- OSError – when the document cannot be read.

## 7. Unit Testing

Automated tests are available in `test_hashing_unit.py`.

The tests check:

1. Correct SHA-256 hash generation.
2. Different hashes for modified documents.
3. Detection of missing files.
4. Same hash for repeated hashing of an unchanged document.

Run the tests using:

`python -m unittest test_hashing_unit -v`

All four tests have passed successfully.

## 8. Project Structure

```text
SHA256/
│
├── hashing.py
├── test_hashing.py
├── test_hashing_unit.py
└── README.md
```