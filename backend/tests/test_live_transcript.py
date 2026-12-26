from unittest.mock import Mock
from uuid import uuid4

from app.services.live_transcript import meeting_turn
from app.services.recording import Recording


def test_resumed_turn_offsets():
    recording = Mock(spec=Recording)

    recording.session_id = uuid4()
    recording.sequence = 2
    recording.offset_ms = 600000
    recording.turn_offset = 50

    event = {
        "turn_order": 0,
        "speaker_label": "A",
        "transcript": "Hello",
        "end_of_turn": True,
        "words": [
            {
                "text": "Hello",
                "start": 1000,
                "end": 1500,
                "confidence": 0.98,
            }
        ],
    }

    result = meeting_turn(recording, event)

    assert result["turn_order"] == 50

    assert result["speaker_label"] == "A (session 2)"

    assert result["words"][0]["start"] == 601000

    assert result["words"][0]["end"] == 601500

    assert result["words"][0]["confidence"] == 0.98

    # Original provider event remains unchanged.
    assert event["words"][0]["start"] == 1000


def test_first_session_turn():
    recording = Mock(spec=Recording)

    recording.session_id = uuid4()
    recording.sequence = 1
    recording.offset_ms = 0
    recording.turn_offset = 0

    event = {
        "turn_order": 3,
        "speaker_label": "B",
        "transcript": "Testing",
        "end_of_turn": True,
        "words": [
            {
                "text": "Testing",
                "start": 200,
                "end": 500,
                "confidence": 0.95,
            }
        ],
    }

    result = meeting_turn(recording, event)

    assert result["turn_order"] == 3
    assert result["speaker_label"] == "B"
    assert result["words"][0]["start"] == 200
    assert result["words"][0]["end"] == 500


def test_partial_turn_offset():
    recording = Mock(spec=Recording)

    recording.session_id = uuid4()
    recording.sequence = 3
    recording.offset_ms = 900000
    recording.turn_offset = 80

    event = {
        "turn_order": 2,
        "speaker_label": "A",
        "transcript": "We should",
        "end_of_turn": False,
    }

    result = meeting_turn(recording, event)

    assert result["turn_order"] == 82
    assert result["speaker_label"] == "A (session 3)"
    assert result["end_of_turn"] is False
