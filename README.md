<div align="center">

# Project Vox

**AI meeting notes with a transcript you can check and a task list you can edit.**

[Quick start](#quick-start) · [Sample meetings](#sample-meetings) · [Architecture](#architecture) · [Technical decisions](#technical-decisions) · [Limitations](#limitations) · [Roadmap](#future-improvements)

</div>

Record a conversation or upload an audio file. Vox turns it into a searchable transcript, a topic-based executive summary and suggested action items. Review what was said, correct the transcript and decide which tasks to keep.

## Features

| Workspace | What you can do |
| --- | --- |
| Recording | Start, pause, resume and stop a live recording. Follow the timer and live transcript, or upload MP3, WAV, M4A or WebM audio. |
| Transcript | Jump to a timestamp, replay audio, rename speakers and compare edits with the original transcription. |
| Insights | Review topics, decisions, commitments, risks and open questions. Regenerate insights after correcting the transcript. |
| Tasks | Accept or dismiss suggestions. Add, edit, filter and complete tasks within a meeting. Review the assignee, deadline and priority. |
| Ask Vox | Type or dictate a question about the selected meeting and its saved tasks. |
| History and export | Reopen saved meetings. Export text, Markdown or JSON, download tasks as CSV, or choose **Save as PDF** in the print dialog. |

## Quick start

These instructions cover Windows 10 and 11. Download and extract the GitHub ZIP or clone the repository. Open the folder containing `requirements.txt` and `.env.example` in VS Code. Start each terminal in that folder.

> [!IMPORTANT]
> **Evaluation credentials** — We will email you a complete `.env` file containing the AssemblyAI and Groq API keys and the Groq model setting. Save it beside `.env.example` in the project root. No provider sign-up is required. Keep the file private and out of Git.

### 1. Install dependencies once

Run the installer in PowerShell or Command Prompt with internet access.

```powershell
.\setup.cmd
```

Setup uses WinGet to install missing tools, creates a Python virtual environment, installs backend and frontend packages, and checks the frontend build. If it created a placeholder `.env`, replace it with the emailed file. An existing `.env` is preserved. Restart VS Code if new tools were installed.

<details>
<summary><strong>Manual installation with pip and npm</strong></summary>

Use this alternative if you prefer to install dependencies yourself. You need Python 3.12, Node.js 22.12 or newer with npm, and FFmpeg with FFprobe. Run only the commands for missing tools, then restart VS Code.

```powershell
winget install --id Python.Python.3.12 --exact
winget install --id OpenJS.NodeJS.LTS --exact
winget install --id Gyan.FFmpeg --exact
```

The repository includes [requirements.txt](requirements.txt) for Python and [package-lock.json](frontend/package-lock.json) for npm. Install both sets of packages from the project root.

```powershell
py -3.12 -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci --prefix frontend --include=dev
```

</details>

### 2. Start both services

Open two terminals using **Terminal → New Terminal** in VS Code. Run the shortcuts below and leave both terminals open.

| Terminal | Command from the project root | Service |
| --- | --- | --- |
| 1 | `.\backend.cmd` | [FastAPI status](http://127.0.0.1:8000/system/status) |
| 2 | `.\frontend.cmd` | [Vox workspace](http://localhost:5173) |

<details>
<summary><strong>Run Python and npm directly in the IDE</strong></summary>

Use these commands instead of the shortcuts. Start both terminals in the project root.

**Terminal 1 — FastAPI**

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — React and Vite**

```powershell
cd frontend
npm run dev -- --host localhost --port 5173 --strictPort
```

If PowerShell blocks `npm.ps1`, use `npm.cmd` in place of `npm`.

</details>

### 3. Open Vox

Visit **[http://localhost:5173](http://localhost:5173)**. Allow microphone access for live recording, or start with a sample below. Press **Ctrl+C** in each terminal to stop. On subsequent launches, start at step 2.

## Sample meetings

Both recordings use synthetic voices. The second tests whether Vox can distinguish an early proposal from the final agreement.

| Recording | Duration | What to check |
| --- | ---: | --- |
| [Launch standup](samples/launch-standup.mp3) | 0:39 | Ben owns the urgent sign-out fix due by noon today. The onboarding guide remains unassigned and low priority. |
| [Pilot deadline changes](samples/pilot-deadline-changes.mp3) | 0:59 | Priya takes over the invitations from Ben. The final deadline is Friday at 10 AM. The demo stays on Thursday morning. |

### Reviewer walkthrough

1. Choose **Upload audio**, select the second MP3 and click **Upload and transcribe**.
2. Choose **Open meeting**. Use a timestamp to replay the handoff from Ben to Priya, then select **Generate notes**.
3. Open **Chat** and ask Vox *“Who is sending the invitations, and which deadline did the team settle on?”* Compare the answer with the final exchange.
4. In **Insights**, **Accept** a task suggestion, mark it complete and reopen the meeting from history. Check that the status persists, then export the task list as CSV.
5. To check error handling, try an empty MP3. Verify that Vox reports the problem and lets you choose a valid recording.

## Architecture

```mermaid
flowchart TB
    UI["React + TypeScript<br/>Vite and TanStack Query"]
    subgraph Server["FastAPI backend"]
        Live["Live recording"]
        Upload["File upload"]
        Meetings["Meeting workspace"]
        Audio["FFmpeg and FFprobe"]
        AI["Analysis and Ask Vox"]
        Validation["Pydantic schema validation"]
        Upload --> Audio
        Meetings -->|Meeting context| AI
        AI -->|Structured insights| Validation
    end

    UI <-->|WebSocket| Live
    UI -->|HTTP upload| Upload
    UI <-->|HTTP requests and polling| Meetings
    Live <-->|Audio and live turns| ASR["AssemblyAI"]
    Audio -->|Validated recording| ASR
    ASR -->|Completed transcript| Meetings
    AI <-->|Request and response| Groq["Groq"]
    Live --> Files[("Local audio files")]
    Upload --> Files
    Live -->|Transcript turns| DB[("SQLite via SQLAlchemy")]
    Meetings <--> DB
    Validation -->|Validated insights| DB
```

The [frontend](frontend/src) manages capture, playback and review. The [backend](backend/app) handles provider calls and persistence. On first launch, it initializes SQLite at `backend/meetings.db`. Audio files are stored under `backend/uploads/`.

**Data handling** — The backend sends audio to AssemblyAI for transcription, including dictated questions. Groq receives transcript content for analysis. Ask Vox also sends the question and relevant meeting task details. API keys stay on the backend. Obtain permission before processing real conversations.

## Technical decisions

Live recordings and uploaded files take different paths. During a meeting, people want to see words as they speak. With a finished recording, they want to know the file is usable and that retrying an upload is safe.

| Decision | Why we chose it | Trade-off |
| --- | --- | --- |
| Stream live audio over WebSockets | A single connection carries microphone audio to the server and transcript updates back to the screen. | A dropped connection can interrupt transcription, so Vox needs a way to resume the session. |
| Upload complete files over HTTP | FFmpeg can check the entire recording for corruption before Vox sends it for transcription. | Users wait for the upload and checks to finish. Periodic status checks can also delay the final update. |
| Reuse an upload ID on retries | If the server saved a meeting but the browser missed the response, retrying returns the same meeting. | This protects retries only. Selecting the same file again starts a new upload. |
| Use AssemblyAI and Groq | Reviewers can transcribe audio and generate notes without downloading models or running them locally. | Audio and transcript content go to external services, so privacy, connectivity and provider quotas matter. |
| Analyze long meetings in sections | Smaller requests fit the model’s limits. Overlapping sections help preserve context when a discussion crosses a boundary. | More requests take longer. A decision in one section can still be reversed later, so Vox must reconcile the results. |
| Validate AI responses with Pydantic | The dashboard gets predictable fields for topics, owners, deadlines and priorities. | An incomplete response may require another attempt. A correctly formatted answer can still name the wrong owner. |
| Review tasks before saving them | A suggestion like “Maybe Ben could do it” should not automatically become Ben’s assignment. | Users spend an extra step accepting or dismissing suggestions. |
| Store meetings in SQLite and audio on disk | A fresh installation can save and reopen meetings without a separate database server. | History stays on one machine. Backups need both the database and the audio files. |

## Limitations

- Transcription and analysis need internet access and available provider quota. A configured key can still be expired or rate-limited.
- Uploads default to **100 MB** and **120 minutes**. Long transcripts are processed in chunks and can exceed the configured analysis budget.
- Overlapping speech and similar voices can lead to incorrect speaker labels. Check names, relative dates and inferred priorities against the recording before sharing.
- Vox is designed for local use. Keep both services on localhost.

## Future improvements

| Area | Planned direction |
| --- | --- |
| Gmail and Outlook | Draft a follow-up email with decisions, owners and deadlines for the organizer to review. |
| Google Calendar and Outlook Calendar | Link recordings to calendar events and schedule follow-ups from action items. |
| Slack and Microsoft Teams | Preview and share selected highlights with a channel. |
| Jira, Asana and Trello | Create tickets from approved tasks and sync completion status back to the meeting. |
| Notion and Google Docs | Publish notes using a team's preferred template. |
| Speaker recognition | Let recurring participants opt in to name recognition across meetings. |
| Task verification | Link each proposed owner and deadline directly to the transcript passage that confirms it. |
| Offline transcription | Offer local speech recognition for meetings with limited connectivity. |
