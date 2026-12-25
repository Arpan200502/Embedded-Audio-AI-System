import asyncio
from pathlib import Path

from fastapi import UploadFile

from app.services.audio import save_audio
from app.services.inspection import inspect_audio


def main() -> None:
    path = Path("../samples/test.mp3")

    with path.open("rb") as file:
        upload = UploadFile(
            filename=path.name,
            file=file,
        )

        stored_audio = asyncio.run(save_audio(upload))

        print("STORED AUDIO")
        print(stored_audio.model_dump_json(indent=4))

        metadata = inspect_audio(stored_audio)

        print("AUDIO METADATA")
        print(metadata.model_dump_json(indent=4))


if __name__ == "__main__":
    main()
