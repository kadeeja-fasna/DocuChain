def get_explorer_data(blockchain):

    explorer_data = []

    # Check whether the entire blockchain is valid
    chain_valid = blockchain.is_chain_valid()

    # Collect information about every block
    for block in blockchain.chain:

        block_data = {
            "index": block.index,
            "timestamp": block.timestamp,
            "document_hash": block.document_hash,
            "previous_hash": block.previous_hash,
            "block_hash": block.hash,
            "chain_valid": chain_valid
        }

        explorer_data.append(block_data)

    return explorer_data