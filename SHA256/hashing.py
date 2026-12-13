import hashlib


def generate_file_hash(file_path):
    """
    Generate the SHA-256 hash of a document.
    """

    sha256_hash = hashlib.sha256()

    try:
        with open(file_path, "rb") as file:

            for chunk in iter(lambda: file.read(4096), b""):
                sha256_hash.update(chunk)

    except FileNotFoundError:
        raise FileNotFoundError(f"File not found: {file_path}") from None

    except OSError as error:
        raise OSError(f"Could not read file: {file_path}") from error

    return sha256_hash.hexdigest()