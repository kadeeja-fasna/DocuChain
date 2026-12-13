from blockchain import Blockchain

# Create a new blockchain
my_blockchain = Blockchain()

# Add two document hashes
my_blockchain.add_block("document_hash_123")
my_blockchain.add_block("document_hash_456")

# Display all blocks
for block in my_blockchain.chain:
    print("\nBlock Index:", block.index)
    print("Document Hash:", block.document_hash)
    print("Previous Hash:", block.previous_hash)
    print("Block Hash:", block.hash)

# Check blockchain validity
print("\nIs Blockchain Valid?", my_blockchain.is_chain_valid())
# Test tampering detection

print("\n--- Tampering Test ---")

# Modify the document hash in Block 1
my_blockchain.chain[1].document_hash = "modified_document_hash"

# Check blockchain validity again
print("Is Blockchain Valid After Tampering?",
      my_blockchain.is_chain_valid())