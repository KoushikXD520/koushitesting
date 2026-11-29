import { useEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { chooseCase, dismissDialog, handleClick, handleForm, meter, reportFormError, startWorkspace, toast, workspace } from './controller.js';
import { Dialog } from './dialogs.jsx';
import { Dashboard, Heading, Sidebar, Topbar, VoicePanel, sections } from './ui.jsx';
import { Editor, History, Investigation, Recordings, ReporterProfile } from './workspace.jsx';
import './style.css';

function currentView(s) {
  switch (s.section) {
    case 'investigations': return <Investigation s={s} onCaseChange={chooseCase} />;
    case 'recordings': return <Recordings s={s} onCaseChange={chooseCase} />;
    case 'editor': return <Editor s={s} onCaseChange={chooseCase} />;
    case 'history': return <History history={s.history} query={s.query} />;
    case 'profile': return <ReporterProfile config={s.config} profile={s.profile} browser={s.browser} />;
    default: return <Dashboard dashboard={s.dashboard} loadError={s.loadError} />;
  }
}

function dispatchAction(event) {
  const control = event.target.closest('[data-action]');
  if (control) handleClick(control.dataset.action, control.dataset.id || '').catch(error => toast(error.message, true));
}

function submitForm(event) {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const submitter = event.nativeEvent.submitter;
  if (submitter) submitter.disabled = true;
  handleForm(form).catch(error => reportFormError(form, error)).finally(() => { if (submitter) submitter.disabled = false; });
}

function App() {
  const s = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot);

  useEffect(startWorkspace, []);
  useEffect(() => { document.title = `${sections[s.section]} · ${s.config.appName}`; }, [s.section, s.config.appName]);

  return <div onClick={dispatchAction} onSubmit={submitForm}>
    <a href="#main" className="skip">Skip to workspace</a>
    <div className="application">
      <Sidebar config={s.config} profile={s.profile} section={s.section} />
      <div className="shell">
        <Topbar config={s.config} section={s.section} />
        <main id="main" className="main">
          <Heading section={s.section} ws={s.ws} />
          <VoicePanel voice={s.voice} section={s.section} meter={meter} />
          <div id="content">{currentView(s)}</div>
        </main>
      </div>
    </div>
    <Dialog model={s.modal} dismiss={dismissDialog} />
    {s.toast && <div id="toast" className={`toast${s.toast.error ? ' error' : ''}`} role="status">{s.toast.message}</div>}
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
