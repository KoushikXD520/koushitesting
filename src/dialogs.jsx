import { useLayoutEffect, useRef } from 'react';
import { Action } from './ui.jsx';

const languages = [['und', 'Unknown or mixed'], ['en', 'English'], ['hi', 'Hindi'], ['te', 'Telugu']];

function TextField({ children, name, value = '', max = 180, required, placeholder }) {
  return <label>{children}<input name={name} defaultValue={value} maxLength={max} required={required} placeholder={placeholder} /></label>;
}

function Area({ children, name, value = '', max = 4000, required, placeholder }) {
  return <label>{children}<textarea name={name} defaultValue={value} maxLength={max} rows={5} required={required} placeholder={placeholder} /></label>;
}

function Check({ children, name, checked, required }) {
  return <label className="check">
    <input type="checkbox" name={name} defaultChecked={Boolean(checked)} required={required} /><span>{children}</span>
  </label>;
}

function Select({ children, name, options, value }) {
  return <label>{children}<select name={name} defaultValue={value || options[0][0]}>
    {options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
  </select></label>;
}

function definition({ kind, id, payload }) {
  switch (kind) {
    case 'voice': {
      const { wispr, browser } = payload;
      const providers = [...(wispr ? [['wispr', 'Wispr Flow (preferred)']] : []), ...(browser ? [['browser', 'Browser speech recognition']] : [])];
      return {
        title: 'Start a voice session', label: 'Enable voice',
        description: 'After activation, speak normally and pause between commands. You can mute the microphone at any time.',
        fields: <>
          <Select name="provider" options={providers}>Command transcription</Select>
          <Check name="consent" required>Allow the selected service to receive speech for voice commands.</Check>
          {browser && <Check name="wake">Allow browser speech recognition to receive interview speech for the “Hey Reporter” activation phrase. Get permission from all participants first.</Check>}
        </>
      };
    }
    case 'create':
      return { title: 'New investigation', label: 'Create investigation', fields: <>
        <TextField name="title" max={140} required>Title</TextField><Area name="description" max={3000}>Description</Area>
      </> };
    case 'case-edit':
      return { title: 'Investigation settings', fields: <>
        <TextField name="title" value={payload.title} max={140} required>Title</TextField>
        <Area name="description" value={payload.description} max={3000}>Description</Area>
        <Select name="status" options={ [['active', 'Active'], ['closed', 'Closed']] } value={payload.status}>Status</Select>
        <Action action="delete-case" id={payload.id} variant="text danger-text">Delete investigation…</Action>
      </> };
    case 'delete-case':
      return { title: 'Delete investigation', label: 'Delete permanently', danger: true,
        description: 'This permanently deletes the investigation, original audio, source material and editorial history.',
        fields: <TextField name="title" max={140} required>Re-enter the full title</TextField> };
    case 'import':
      return { title: 'Import labelled transcript', label: 'Import transcript',
        description: 'Enter one speaker-labelled segment per line. Timing is optional. The imported text is preserved.',
        fields: <>
          {!id && <TextField name="title" placeholder="Imported transcript">Source title</TextField>}
          <Select name="language" options={languages}>Language</Select>
          <Area name="transcript" max={100000} required placeholder={'Speaker 1: The statement goes here.\n[00:04–00:12] Speaker 2: An optional timestamp makes audio searchable.'}>Speaker-labelled lines</Area>
        </> };
    case 'document':
      return { title: 'Add evidence', label: 'Add evidence', fields: <>
        <Select name="kind" options={ [['document', 'Document'], ['observation', 'Reporter observation']] }>Source type</Select>
        <TextField name="title" required>Source title</TextField>
        <Area name="body" max={40000} required>Source text</Area>
        <TextField name="location" max={100}>Location (optional)</TextField>
        <TextField name="period" max={100}>Period (optional)</TextField>
      </> };
    case 'upload':
      return { title: 'Upload original audio', label: 'Upload audio', description: 'Supported audio files up to 30 MB.', fields: <>
        <label>Audio file<input name="file" type="file" accept="audio/*,.webm,.wav,.mp3,.m4a,.ogg,.flac" required /></label>
        <TextField name="title">Recording title</TextField>
        <Check name="consent" required>I have consent or authorization to store this recording.</Check>
      </> };
    case 'transcribe':
      return { title: 'Transcribe with Deepgram', label: 'Start transcription',
        description: 'Speaker labels and timestamps are generated after recording. Review any uncertain assignments.',
        fields: <>
          <Select name="language" options={languages}>Audio language</Select>
          <Check name="allowExternal" required>I have permission to send this recording to Deepgram for transcription.</Check>
        </> };
    case 'discard-audio':
      return { title: 'Discard local recording', label: 'Discard recording', danger: true,
        description: 'This permanently removes the copy waiting on this device.' };
    case 'correct':
      return { title: 'Review transcript segment', label: 'Save correction', description: 'The original transcript and audio are preserved.', fields: <>
        <p className="notice">{payload.original}</p>
        <Area name="correction" value={payload.correction || payload.original} max={12000}>Corrected transcript</Area>
        <Area name="translation" value={payload.translation || ''} max={12000}>Translation (optional)</Area>
        <Select name="language" options={languages} value={payload.language}>Original language</Select>
        <Check name="reviewed" checked={!payload.review}>Mark this segment reviewed.</Check>
      </> };
    case 'person-edit':
      return { title: 'Edit interviewee', fields: <>
        <TextField name="name" value={payload.name}>Name</TextField>
        <TextField name="role" value={payload.role}>Occupation or role</TextField>
        <TextField name="organization" value={payload.organization}>Organization</TextField>
        <TextField name="relationship" value={payload.relationship}>Relationship to the reporting</TextField>
        <Area name="notes" value={payload.notes}>Reporter observations</Area>
        <Check name="confidential" checked={payload.confidential}>Mark this source confidential.</Check>
      </> };
    case 'claim-review':
      return { title: 'Review claim', fields: <>
        <blockquote className="notice">“{payload.quotation}”</blockquote>
        <Select name="status" value={payload.verification} options={[
          ['attributed', 'Attributed'], ['unverified', 'Unverified'], ['partly_supported', 'Partly supported'], ['verified', 'Independently verified by reporter']
        ]}>Verification</Select>
        <Area name="notes" value={payload.notes}>Verification sources or reporter notes</Area>
        <Check name="confirm">I independently verified this claim.</Check>
      </> };
    case 'question-answer':
      return { title: 'Answer investigative question', fields: <>
        <p className="notice">{payload.question}</p>
        <Area name="answer" value={payload.answer} required>Reporter clarification</Area>
      </> };
    case 'discrepancy-review':
      return { title: 'Resolve discrepancy', label: 'Record resolution', fields: <>
        <Area name="resolution" required>Decision and supporting evidence</Area>
        <Check name="confirm" required>I confirm this resolution as the reporter.</Check>
      </> };
    case 'regenerate':
      return { title: 'Generate a new draft revision', label: 'Generate revision',
        description: 'The current draft and its edit history will be preserved.' };
    case 'headline':
      return { title: 'Edit headline', fields: <TextField name="text" value={payload.headline} required>Headline</TextField> };
    case 'block-edit': {
      const { block, claims } = payload;
      return { title: `Edit paragraph ${id}`, fields: <>
        <Area name="text" value={block.content} max={5000} required>Paragraph</Area>
        <fieldset><legend>Evidence supporting this paragraph</legend>
          {claims.map(claim => <Check key={claim.id} name={`evidence:${claim.id}`} checked={block.evidence.includes(claim.id)}>
            {claim.source} · {claim.content.slice(0, 100)}
          </Check>)}
        </fieldset>
        <Check name="confirm" required>I confirm this replacement and reviewed the selected evidence.</Check>
      </> };
    }
    case 'approve':
      return { title: `Approve revision ${id}`, label: 'Approve revision', description: 'Approval is recorded locally and enables export.',
        fields: <Check name="acknowledge" required>I reviewed the evidence and acknowledge remaining reporting issues.</Check> };
    case 'preferences':
      return { title: 'Set preferences', fields: <>
        <Check name="prefer_short" checked={payload.short}>Use shorter headlines in new drafts.</Check>
        <TextField name="term" max={100}>Preferred local term or spelling (optional)</TextField>
      </> };
    default:
      throw new Error(`Unknown dialog ${kind}`);
  }
}

export function Dialog({ model, dismiss }) {
  const element = useRef(null);
  const visible = Boolean(model);
  useLayoutEffect(() => {
    if (!visible) return undefined;
    const dialog = element.current;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [visible]);
  if (!model) return null;
  const { title, description, fields, danger, label = 'Save' } = definition(model);
  return <dialog ref={element} id="dialog" aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); dismiss(); }}>
    <div className="dialog-head">
      <div><h2 id="dialog-title">{title}</h2>{description && <p>{description}</p>}</div>
      <button className="close-dialog" type="button" data-action="close-dialog" aria-label="Close">×</button>
    </div>
    <form key={model.serial} className="stack" data-form={model.kind} data-id={model.id}>
      {fields}<p className="form-error" aria-live="assertive">{model.error}</p>
      <div className="dialog-actions">
        <Action action="close-dialog">Cancel</Action>
        <button className={`button ${danger ? 'danger' : 'primary'}`} type="submit">{label}</button>
      </div>
    </form>
  </dialog>;
}
