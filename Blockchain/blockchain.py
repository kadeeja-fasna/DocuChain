from block import Block


class Blockchain:

    def __init__(self):
        self.chain = [self.create_genesis_block()]

    # Create the first block
    def create_genesis_block(self):
        return Block(0, "GENESIS", "0")

    # Get the latest block
    def get_latest_block(self):
        return self.chain[-1]

    # Add a new document block
    def add_block(self, document_hash):

        previous_block = self.get_latest_block()

        new_block = Block(
            len(self.chain),
            document_hash,
            previous_block.hash
        )

        self.chain.append(new_block)

    # Validate the blockchain
    def is_chain_valid(self):

        # Check whether the blockchain is empty
        if len(self.chain) == 0:
            return False

        # Check the Genesis block
        genesis_block = self.chain[0]

        if genesis_block.index != 0:
            return False

        if genesis_block.document_hash != "GENESIS":
            return False

        if genesis_block.previous_hash != "0":
            return False

        if genesis_block.hash != genesis_block.calculate_hash():
            return False

        # Check all remaining blocks
        for i in range(1, len(self.chain)):

            current_block = self.chain[i]
            previous_block = self.chain[i - 1]

            # Check current block hash
            if current_block.hash != current_block.calculate_hash():
                return False

            # Check previous hash link
            if current_block.previous_hash != previous_block.hash:
                return False

        return True