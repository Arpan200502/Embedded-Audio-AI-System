from app.schemas.transcript import Result, Segment
from app.services.intelligence import analyze_meeting

transcript = Result(
    status="completed",
    segments=[
        Segment(
            speaker="A",
            label="A",
            start=0,
            end=5000,
            text=(
                "We need to decide whether to use USB or Bluetooth for our microphone."
            ),
        ),
        Segment(
            speaker="B",
            label="B",
            start=5000,
            end=10000,
            text=(
                "Bluetooth introduces additional latency. "
                "Let's use USB for the initial release."
            ),
        ),
        Segment(
            speaker="A",
            label="A",
            start=10000,
            end=15000,
            text=(
                "Agreed. Rahul will complete firmware "
                "testing by Friday. This is blocking launch."
            ),
        ),
        Segment(
            speaker="B",
            label="B",
            start=15000,
            end=20000,
            text=(
                "Actually, Rahul confirmed he will finish testing by Thursday instead."
            ),
        ),
        Segment(
            speaker="A",
            label="A",
            start=20000,
            end=25000,
            text=(
                "I will prepare the product demonstration. "
                "We still need to decide the retail price."
            ),
        ),
    ],
)

result = analyze_meeting(transcript)

print(result.model_dump_json(indent=4))
