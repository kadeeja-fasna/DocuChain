from blockchain import Blockchain
from explorer import get_explorer_data

# Create a blockchain
my_blockchain = Blockchain()

# Add two document hashes
my_blockchain.add_block("document_hash_123")
my_blockchain.add_block("document_hash_456")

# Get explorer information
explorer_data = get_explorer_data(my_blockchain)

# Display the information
print("\n--- BLOCKCHAIN EXPLORER ---")

for block in explorer_data:
    print("\nBlock Index:", block["index"])
    print("Timestamp:", block["timestamp"])
    print("Document Hash:", block["document_hash"])
    print("Previous Hash:", block["previous_hash"])
    print("Block Hash:", block["block_hash"])
    print("Blockchain Valid:", block["chain_valid"])