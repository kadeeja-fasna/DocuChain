from block import Block

# Create the first block
block1 = Block(
    index=0,
    document_hash="abc123",
    previous_hash="0"
)

print("Block Index:", block1.index)
print("Document Hash:", block1.document_hash)
print("Previous Hash:", block1.previous_hash)
print("Block Hash:", block1.hash)
print("Timestamp:", block1.timestamp)