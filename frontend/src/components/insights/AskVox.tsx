import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowUp, MessageCircle, Mic, Square } from "lucide-react";
import { useQuestionDictation } from "../../hooks/useQuestionDictation";
import { ApiError, askVox } from "../../api/intelligence";
import { getErrorRetryAfterSeconds } from "../../utils/processing";
import { Button, LoadingSpinner, TextArea } from "../ui/UI";

export default function AskVox({ meetingId, active }: { meetingId: string; active: boolean }) {
  const [draft, setDraft] = useState("");
  const voice = useQuestionDictation(active, draft, setDraft);
  const question = draft.trim();
  const request = useMutation({
    mutationFn: (text: string) => askVox(meetingId, text),
    retry: false,
    networkMode: "always",
    gcTime: 0,
    onSuccess: () => setDraft(""),
  });
  const delay = getErrorRetryAfterSeconds(request.error);
  const error = request.error instanceof ApiError
    ? request.error.message
    : "Could not reach Vox. Check the server connection and try again.";

  return (
    <section className="vox-ask">
      <header className="vox-tab-heading">
        <h2><MessageCircle size={18} aria-hidden /> Ask Vox</h2>
      </header>
      <form className="vox-ask-form" onSubmit={event => {
        event.preventDefault();
        if (question && !voice.busy && !request.isPending) request.mutate(question);
      }}>
        <TextArea
          aria-label="Question about this meeting"
          aria-describedby="vox-ask-disclosure"
          placeholder="What did we decide in this meeting?"
          rows={3}
          maxLength={1000}
          value={draft}
          readOnly={request.isPending || voice.busy}
          onChange={event => setDraft(event.target.value)}
        />
        <div className="vox-ask-controls">
          <small>{draft.length} / 1000</small>
          <Button type="button" size="small" className="vox-ask-mic"
            aria-label={voice.label}
            title={voice.label}
            aria-pressed={voice.busy} aria-describedby="vox-voice-status"
            disabled={request.isPending || !voice.ready || (!voice.busy && draft.length >= 1000)}
            onClick={voice.toggle}>
            {voice.busy ? <Square size={13} fill="currentColor" aria-hidden /> : <Mic size={16} aria-hidden />}
          </Button>
          <Button type="submit" variant="primary" size="small" disabled={!question || voice.busy || request.isPending}>
            <ArrowUp size={15} aria-hidden />{request.isPending ? "Asking…" : "Ask"}
          </Button>
        </div>
        <small id="vox-voice-status" role="status">{voice.message}</small>
      </form>
      <p id="vox-ask-disclosure">
        Ask sends your question and this meeting’s transcript and task details to Groq.
        Each question is answered independently.
      </p>
      {request.isPending && <div role="status"><LoadingSpinner label="Reviewing this meeting…" /></div>}
      {request.isError && <p className="vox-form-error" role="alert">
        {error}{delay ? " Try again in " + delay + " seconds." : ""}
      </p>}
      <div aria-live="polite" aria-busy={request.isPending}>
        {request.data && <article className="vox-ask-answer">
          <h3>{request.variables}</h3>
          {request.data.partial && <small>Only selected excerpts fit in this request. Some details may be missing.</small>}
          <p>{request.data.answer}</p>
        </article>}
      </div>
    </section>
  );
}
