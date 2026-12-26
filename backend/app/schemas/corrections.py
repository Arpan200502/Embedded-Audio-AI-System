from pydantic import BaseModel, ConfigDict, Field


class Rename(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    label: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=100)


class Edit(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    text: str | None = Field(
        default=None,
        min_length=1,
        max_length=10000,
    )

    speaker: str | None = Field(
        default=None,
        min_length=1,
        max_length=100,
    )


class Restore(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: bool = False
    speaker: bool = False


class DismissSpeaker(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    label: str = Field(min_length=1, max_length=100)


class MergeSpeakers(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    source_label: str = Field(min_length=1, max_length=100)
    target_label: str = Field(min_length=1, max_length=100)
