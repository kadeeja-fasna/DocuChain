# DocuChain – Blockchain Module

## 1. Introduction

The Blockchain module is part of the DocuChain document storage and verification system.

It uses a custom Python blockchain to store document SHA-256 hashes. This helps identify whether a registered document has been modified.

## 2. Main Features

- Creation of blockchain blocks.
- Genesis block creation.
- Linking blocks using previous block hashes.
- Blockchain validation.
- Detection of document tampering.
- Document registration.
- Document verification.
- Blockchain Explorer data service.

## 3. Project Files

| File | Description |
|---|---|
| `block.py` | Defines the Block class and calculates block hashes. |
| `blockchain.py` | Creates and manages the blockchain. |
| `document_storage.py` | Registers documents and stores their hashes. |
| `verification.py` | Verifies documents by comparing SHA-256 hashes. |
| `explorer.py` | Provides blockchain information for display. |
| `test_block.py` | Demonstrates block creation. |
| `test_blockchain.py` | Demonstrates blockchain creation and tampering detection. |
| `test_verification.py` | Demonstrates document verification. |
| `test_explorer.py` | Demonstrates Explorer information. |
| `test_blockchain_unit.py` | Contains automated blockchain tests. |
| `test_verification_unit.py` | Contains automated verification tests. |
| `test_explorer_unit.py` | Contains automated Explorer tests. |

## 4. Document Verification

The system generates a SHA-256 hash for each document.

During verification, the submitted document's hash is compared with its originally registered hash.

Possible results:

- **MATCH:** The submitted document has the same content as the originally registered document.
- **MISMATCH:** The submitted document has different content from the originally registered document.
- **NOT FOUND:** The document is not registered in the system.

## 5. Blockchain Explorer

The Explorer service provides the following information for each block:

- Block index
- Timestamp
- Document hash
- Previous block hash
- Current block hash
- Blockchain validation status

The returned information can be used by the frontend or backend to display blockchain records.

## 6. Running the Tests

Open the terminal inside the `Blockchain` folder.

Run the blockchain tests:

```bash
python -m unittest test_blockchain_unit -v
```

Run the verification tests:

```bash
python -m unittest test_verification_unit -v
```

Run the Explorer tests:

```bash
python -m unittest test_explorer_unit -v
```

Run all three automated test files together:

```bash
python -m unittest test_blockchain_unit test_verification_unit test_explorer_unit -v
```

## 7. Current Storage Limitation

The current prototype uses in-memory storage.

Registered document information and blockchain records are held in program memory and are lost when the program stops.

Permanent database storage and integration will be coordinated with the backend development team.

## 8. Technologies Used

- Python
- SHA-256
- hashlib
- JSON
- unittest
- pathlib
- datetime

## 9. Responsibility

This module was developed as part of Person 3's responsibilities in the DocuChain project.

It provides the blockchain functionality, document hashing and verification logic, Explorer data service and automated tests.