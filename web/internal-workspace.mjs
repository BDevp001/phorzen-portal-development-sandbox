import {escapeHtml as esc} from './portal-model.mjs';
import {internalModel,internalRows,internalHash,internalSegments,internalStatuses} from './internal-model.mjs';
const label={dashboard:'Dashboard',practices:'Practices',actions:'Action Tracker',documents:'Documents',submissions:'Submissions',followups:'Follow-Ups',reporting:'Reporting',support:'Support',configuration:'Practice responsibility',application:'Application'};
const date=v=>{if(!v)return 'Not recorded';try{return new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Karachi'}).format(new Date(v));}catch{return 'Date unavailable';}};
const href=(r,updates={})=>internalHash({...r,...updates});
const link=(title,r,updates={},cls='internal-link')=>`<a class="${cls}" href="${esc(href(r,updates))}">${esc(title)}</a>`;
const summaryLink=(title,count,r,updates={},cls='internal-summary-link')=>`<a class="${cls}" href="${esc(href(r,updates))}"><span>${esc(title)}</span><strong>${count}</strong>${cls.includes('dashboard')?'<small>Open document approval</small>':''}</a>`;
const act=(action,disabled=false)=>`<button type="button" class="internal-action" data-action="action" data-id="${esc(action.id)}" ${disabled?'disabled':''}>${esc(action.label.replace(/synthetic /g,''))}</button>`;
const versionLink=v=>v?`<button type="button" class="internal-link" data-action="download" data-id="${esc(v.id)}">View version ${v.number}</button>`:'';
function context(row){return row.scope.length?row.scope.map(s=>`<span>${esc(s.provider)} · ${esc(s.payer)} · ${esc(s.state)}</span>`).join(''):'<span>Practice document</span>';}
function table(m,rows,pending){return `<div class="internal-table-scroll"><table class="internal-table internal-work-table"><caption class="sr-only">Work for ${esc(m.practice.name)}</caption><thead><tr><th scope="col">Work / evidence</th><th scope="col">Provider / payer</th><th scope="col">Current state</th><th scope="col">Next action</th></tr></thead><tbody>${rows.map(row=>`<tr data-work-id="${esc(row.id)}"><th scope="row"><strong>${esc(row.title)}</strong>${row.version?`<small>Version ${row.version.number} · ${esc(row.version.fileName)}</small>${versionLink(row.version)}`:''}${row.hasFile&&row.documentId?`<button type="button" class="internal-link" data-action="staff-document-preview" data-id="${esc(row.documentId)}">View uploaded file</button><pre class="internal-file-preview" data-staff-document-preview hidden></pre>`:''}${row.completedAt?`<small>Occurred ${esc(date(row.completedAt))}<br>Recorded ${esc(date(row.recordedAt))}<br>By ${esc(row.completedBy===m.actor.id?m.actor.name:row.completedBy)}</small>`:''}</th><td class="internal-context">${context(row)}</td><td><span class="internal-state" data-state="${row.group}">${esc(row.status)}</span>${row.blockers?.length?`<small>${row.blockers.map(esc).join('<br>')}</small>`:''}</td><td><div class="internal-row-actions">${row.actions.map(a=>act(a,!!pending)).join('')||'<span class="internal-muted">No additional manual update</span>'}</div></td></tr>`).join('')||'<tr><td colspan="4" class="internal-empty">No records match these filters.</td></tr>'}</tbody></table></div>`;}
function tabs(m,r){return `<nav class="internal-tabs" aria-label="Practice work sections">${[['documents','Documents'],['submissions','Submissions'],['followups','Follow-Ups']].map(([page,title])=>link(title,r,{page,segment:undefined,status:undefined,requirementId:undefined},r.page===page?'selected':'')).join('')}</nav>`;}
function reviewTools(r, list, selectedStatus) {
  return `<div class="internal-list-tools">
    <label>Search reviews<input type="search" data-internal-search
      placeholder="Search documents, providers, or payers" value="${esc(list.search ?? '')}"></label>
    <label>Status<select data-internal-filter>
      <option value="all" ${selectedStatus === 'all' ? 'selected' : ''}>All reviews</option>
      <option value="needs_action" ${selectedStatus === 'needs_action' ? 'selected' : ''}>Needs action</option>
      <option value="waiting" ${selectedStatus === 'waiting' ? 'selected' : ''}>Waiting</option>
      <option value="completed" ${selectedStatus === 'completed' ? 'selected' : ''}>Recorded reviews</option>
    </select></label>
    <label>Per page<select data-internal-page-size>
      <option value="5" ${(list.pageSize ?? 5) === 5 ? 'selected' : ''}>5 records</option>
      <option value="10" ${list.pageSize === 10 ? 'selected' : ''}>10 records</option>
    </select></label>
  </div>`;
}
function reviewPagination(page, pageSize, total) {
  const first = total ? page * pageSize + 1 : 0;
  const last = Math.min((page + 1) * pageSize, total);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return `<nav class="internal-pagination" aria-label="Review pages">
    <button type="button" data-action="internal-page" data-id="previous" ${page === 0 ? 'disabled' : ''}>Previous</button>
    <span>Showing ${first}–${last} of ${total}</span>
    <button type="button" data-action="internal-page" data-id="next" ${page >= pageCount - 1 ? 'disabled' : ''}>Next</button>
  </nav>`;
}
function queue(m, r, pending, list = {}) {
  const isDocumentsPage = r.page === 'documents';
  const selectedStatus = r.status ?? 'all';
  const searchText = (list.search ?? '').trim().toLowerCase();
  const pageSize = list.pageSize === 10 ? 10 : 5;

  // Filter only rows already authorized and loaded for this practice.
  let rows = internalRows(m, {
    ...r,
    status: isDocumentsPage && selectedStatus === 'all' ? undefined : selectedStatus
  });
  if (searchText) {
    rows = rows.filter(row => [row.title, row.status,
      ...row.scope.flatMap(item => [item.provider, item.payer, item.state])]
      .join(' ').toLowerCase().includes(searchText));
  }

  // Keep the selected page inside the filtered result range.
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(list.page ?? 0, pageCount - 1);
  const visibleRows = rows.slice(page * pageSize, (page + 1) * pageSize);
  const segment = r.segment ?? (isDocumentsPage ? 'document_approval'
    : r.page === 'submissions' ? 'submissions'
    : r.page === 'followups' ? 'provider_followups' : 'overall');
  const segmentLinks = Object.entries(internalSegments).map(([key, title]) =>
    link(title, r, { page: 'actions', segment: key, status: undefined, requirementId: undefined },
      !r.status && segment === key ? 'selected' : '')).join('');
  const statusLinks = Object.entries(internalStatuses).map(([key, title]) =>
    link(title, r, { segment: undefined, status: key }, r.status === key ? 'selected' : '')).join('');
  const summaries = `<div class="internal-summary internal-doc-summary">
    ${[['needs_action', 'Needs action'], ['waiting', 'Waiting'], ['completed', 'Recorded reviews']]
      .map(([key, title]) => summaryLink(title,
        m.rows.filter(row => row.segment === 'document_approval' && row.group === key).length,
        r, { page: 'documents', status: key },
        `internal-summary-link ${selectedStatus === key ? 'selected' : ''}`)).join('')}
  </div>`;

  return `<h1>${esc(label[r.page])}</h1>
    <p class="internal-intro">${isDocumentsPage
      ? 'Review requested files, check saved uploads, and see completed reviews.'
      : 'Review and record the work here once. Linked tasks and history follow the saved action.'}</p>
    ${tabs(m, r)}
    <div class="internal-toolbar">
      <nav aria-label="Action Tracker segments">${segmentLinks}</nav>
      ${isDocumentsPage ? '' : `<nav aria-label="Work status">${statusLinks}</nav>`}
    </div>
    ${isDocumentsPage ? summaries : ''}
    ${reviewTools(r, list, selectedStatus)}
    ${r.requirementId ? `<p>Showing one exact document context. ${link('Clear document filter', r, { requirementId: undefined })}</p>` : ''}
    ${table(m, visibleRows, pending)}
    ${reviewPagination(page, pageSize, rows.length)}`;
}
function dashboard(m, r, pending, list = {}) {
  const reviews = m.rows.filter(row => row.segment === 'document_approval');
  const groups = [
    ['Needs action', 'needs_action'],
    ['Waiting records', 'waiting'],
    ['Recorded reviews', 'completed']
  ];
  const summary = groups.map(([title, status]) => {
    const count = reviews.filter(row => row.group === status).length;
    return summaryLink(title, count, r, { page: 'documents', status },
      'internal-summary-link internal-dashboard-card');
  }).join('');
  const selectedStatus = list.filter ?? 'needs_action';
  const searchText = (list.search ?? '').trim().toLowerCase();
  const pageSize = list.pageSize === 10 ? 10 : 5;
  let rows = selectedStatus === 'all' ? reviews : reviews.filter(row => row.group === selectedStatus);
  if (searchText) {
    rows = rows.filter(row => [row.title, row.status,
      ...row.scope.flatMap(item => [item.provider, item.payer, item.state])]
      .join(' ').toLowerCase().includes(searchText));
  }
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(list.page ?? 0, pageCount - 1);
  const visibleRows = rows.slice(page * pageSize, (page + 1) * pageSize);

  return `<div class="internal-heading"><div>
      <p class="internal-eyebrow">Practice work</p><h1>Dashboard</h1>
      <p class="internal-intro">${esc(m.practice.name)}</p>
    </div>${link('Open Action Tracker', r,
      { page: 'actions', segment: 'overall', status: undefined }, 'internal-primary')}</div>
    <div class="internal-summary internal-dashboard-summary">${summary}</div>
    <div class="internal-section-heading"><h2>Document approval</h2>
      ${link('All review work', r, { page: 'documents', status: undefined })}
    </div>
    ${reviewTools(r, list, selectedStatus)}
    ${table(m, visibleRows, pending)}
    ${reviewPagination(page, pageSize, rows.length)}
    <section class="internal-note"><h2>Document review</h2>
      <p>Choose a review group above to see its records. Saved outcomes stay linked to the clinic, provider, payer, and document.</p>
    </section>`;
}function directoryPage(m, r, list = {}) {
  const isProviderView = r.view === 'providers';
  const rawSearch = isProviderView ? list.providerSearch : list.practiceSearch;
  const searchText = (rawSearch ?? '').trim().toLowerCase();
  const page = isProviderView ? list.providerPage ?? 0 : list.practicePage ?? 0;
  const pageSize = list.directoryPageSize === 10 ? 10 : 5;

  if (isProviderView) {
    // This list contains providers returned for the selected authorized practice.
    let providers = m.providers.filter(provider => [
      provider.full_name, provider.specialty, provider.email, provider.phone
    ].join(' ').toLowerCase().includes(searchText));
    const pageCount = Math.max(1, Math.ceil(providers.length / pageSize));
    const currentPage = Math.min(page, pageCount - 1);
    const visible = providers.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
    return `${link('← All practices', r, { view: undefined })}
      <h1>Providers · ${esc(m.practice.name)}</h1>
      <p class="internal-intro">Providers linked to this practice.</p>
      <div class="internal-list-tools">
        <label>Search providers<input type="search" data-provider-search
          placeholder="Name, specialty, or email" value="${esc(list.providerSearch ?? '')}"></label>
        <label>Per page<select data-directory-page-size>
          <option value="5" ${pageSize === 5 ? 'selected' : ''}>5 records</option>
          <option value="10" ${pageSize === 10 ? 'selected' : ''}>10 records</option>
        </select></label>
      </div>
      <div class="internal-table-scroll"><table class="internal-table internal-directory-table">
        <caption class="sr-only">Providers in ${esc(m.practice.name)}</caption>
        <thead><tr><th>Provider</th><th>Specialty</th><th>Email</th><th>Phone</th></tr></thead>
        <tbody>${visible.map(provider => `<tr><th scope="row">${esc(provider.full_name)}</th>
          <td data-label="Specialty">${esc(provider.specialty || 'Not specified')}</td>
          <td data-label="Email">${esc(provider.email || 'Not listed')}</td><td data-label="Phone">${esc(provider.phone || 'Not listed')}</td></tr>`).join('')
          || '<tr><td colspan="4" class="internal-empty">No providers match your search.</td></tr>'}</tbody>
      </table></div>${directoryPagination('internal-provider-page', currentPage, pageSize, providers.length)}`;
  }

  // Only assigned practices appear here; provider totals come from the database adapter.
  let practices = m.choices.filter(practice => practice.name.toLowerCase().includes(searchText));
  const pageCount = Math.max(1, Math.ceil(practices.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = practices.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const summary = `<button type="button" class="internal-summary-link internal-directory-summary"
    data-action="scroll-to-section" data-id="practice-list">
    <span>Assigned practices</span><strong>${m.choices.length}</strong><small>Click to view the list</small>
  </button>`;
  return `<div class="internal-heading"><h1>Practices</h1>
    ${m.actor.role === 'admin' ? '<button type="button" class="internal-primary" data-action="add-practice" aria-label="Add practice">+ Add practice</button>' : ''}
  </div>
    <p class="internal-intro">Your assigned clinics and their linked providers.</p>
    <div class="internal-summary internal-practice-summary">${summary}</div>
    <section id="practice-list" class="internal-directory-list">
      <div class="internal-section-heading"><h2>Your practices</h2></div>
      <div class="internal-list-tools">
        <label>Search practices<input type="search" data-practice-search
          placeholder="Search by practice name" value="${esc(list.practiceSearch ?? '')}"></label>
        <label>Per page<select data-directory-page-size>
          <option value="5" ${pageSize === 5 ? 'selected' : ''}>5 records</option>
          <option value="10" ${pageSize === 10 ? 'selected' : ''}>10 records</option>
        </select></label>
      </div>
      <div class="internal-table-scroll"><table class="internal-table internal-directory-table">
        <caption class="sr-only">Assigned practices and provider totals</caption>
        <thead><tr><th>Practice</th><th>Providers</th><th>Payers</th><th>Provider list</th></tr></thead>
        <tbody>${visible.map(practice => `<tr><th scope="row">${esc(practice.name)}</th>
          <td data-label="Providers">${Number.isInteger(practice.providerCount) ? practice.providerCount : '—'}</td>
          <td data-label="Payers">${Number.isInteger(practice.payerCount) ? practice.payerCount : '—'}</td>
          <td data-label="Provider list">${link('View providers', r, { view: 'providers', practiceId: practice.id })}</td></tr>`).join('')
          || '<tr><td colspan="4" class="internal-empty">No practices match your search.</td></tr>'}</tbody>
      </table></div>${directoryPagination('practice-page', currentPage, pageSize, practices.length)}
    </section>`;
}
function directoryPagination(action, page, pageSize, total) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return `<nav class="internal-pagination" aria-label="Directory pages">
    <button type="button" data-action="${action}" data-id="previous" ${page === 0 ? 'disabled' : ''}>Previous</button>
    <span>Showing ${total ? page * pageSize + 1 : 0}–${Math.min((page + 1) * pageSize, total)} of ${total}</span>
    <button type="button" data-action="${action}" data-id="next" ${page >= pageCount - 1 ? 'disabled' : ''}>Next</button>
  </nav>`;
}function reporting(m, list = {}) {
  if (!m.databaseRecords) {
    return `<h1>Reporting</h1>
      <p class="internal-intro">Recorded work attributed to the actual actor and occurrence time.</p>
      <div class="internal-summary">
        <div><dt>Reviews recorded</dt><dd>${m.credits.review}</dd></div>
        <div><dt>Actual submissions</dt><dd>${m.credits.submission}</dd></div>
        <div><dt>Completed follow-ups</dt><dd>${m.credits.followup}</dd></div>
      </div>
      <div class="internal-table-scroll"><table class="internal-table">
        <caption class="sr-only">Earned activity ledger</caption>
        <thead><tr><th>Recorded action</th><th>Actual actor</th><th>Occurred / recorded</th><th>Evidence reference</th></tr></thead>
        <tbody>${[...m.ledger].sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt)).map(event=>
          `<tr><th scope="row">${esc(event.summary)}<small>${esc(event.kind)}</small></th>
          <td>${esc(event.actorId===m.actor.id?m.actor.name:event.actorId)}</td>
          <td>${esc(date(event.occurredAt))}<small>Recorded ${esc(date(event.recordedAt))}<br>Shift day ${esc(event.staffCreditDay)}</small></td>
          <td>${esc(event.reference??event.versionId??'No separate reference recorded')}</td></tr>`).join('')
          || '<tr><td colspan="4" class="internal-empty">No earned action recorded yet.</td></tr>'}</tbody>
      </table></div>`;
  }

  // Keep work status rows distinct from recorded activity events.
  const rows = [
    ...m.workItems.map(item => ({
      id: item.id, kind: 'work', type: item.taskType || 'Work item',
      summary: item.documentName || item.generatedReason || item.taskType || 'Practice work',
      status: item.status, at: item.completedAt || item.updatedAt,
      provider: item.providerName, payer: item.payerName
    })),
    ...m.ledger.map(event => ({
      id: event.id, kind: 'activity', type: event.type || 'Activity',
      summary: event.summary, status: event.synthetic ? 'Synthetic local record' : 'Recorded',
      at: event.occurredAt, provider: event.provider, payer: event.payer
    }))
  ].sort((a,b)=>(b.at??'').localeCompare(a.at??''));
  const filter = list.reportingFilter ?? 'all';
  const query = (list.reportingSearch ?? '').trim().toLowerCase();
  let visibleRows = rows.filter(row => {
    if (filter === 'work') return row.kind === 'work';
    if (filter === 'activity') return row.kind === 'activity';
    if (filter === 'completed') return row.kind === 'work' && String(row.status).toLowerCase() === 'completed';
    return true;
  });
  if (query) visibleRows = visibleRows.filter(row =>
    [row.type,row.summary,row.status,row.provider,row.payer].join(' ').toLowerCase().includes(query));
  const pageSize = list.reportingPageSize === 10 ? 10 : 5;
  const pageCount = Math.max(1,Math.ceil(visibleRows.length/pageSize));
  const page = Math.min(list.reportingPage??0,pageCount-1);
  const pageRows = visibleRows.slice(page*pageSize,(page+1)*pageSize);
  const summaryButton = (title,count,key) => `<button type="button"
    class="internal-summary-link internal-dashboard-card ${filter===key?'selected':''}"
    data-action="reporting-filter" data-id="${key}">
    <span>${title}</span><strong>${count}</strong><small>Show matching records</small>
  </button>`;

  return `<h1>Reporting</h1>
    <p class="internal-intro">Practice work and recorded activity from the local database. Each row shows what kind of record it is.</p>
    <div class="internal-summary internal-dashboard-summary">
      ${summaryButton('Work items',m.workItems.length,'work')}
      ${summaryButton('Completed',m.workItems.filter(item=>String(item.status).toLowerCase()==='completed').length,'completed')}
      ${summaryButton('Activity events',m.ledger.length,'activity')}
    </div>
    <section id="reporting-records" class="internal-directory-list">
      <div class="internal-section-heading"><h2>Practice records</h2></div>
      <div class="internal-list-tools">
        <label>Search records<input type="search" data-reporting-search
          placeholder="Search type, details, provider, or payer" value="${esc(list.reportingSearch??'')}"></label>
        <label>Record type<select data-reporting-filter>
          <option value="all" ${filter==='all'?'selected':''}>All records</option>
          <option value="work" ${filter==='work'?'selected':''}>Work items</option>
          <option value="completed" ${filter==='completed'?'selected':''}>Completed work</option>
          <option value="activity" ${filter==='activity'?'selected':''}>Activity events</option>
        </select></label>
        <label>Per page<select data-reporting-page-size>
          <option value="5" ${pageSize===5?'selected':''}>5 records</option>
          <option value="10" ${pageSize===10?'selected':''}>10 records</option>
        </select></label>
      </div>
      <div class="internal-table-scroll"><table class="internal-table internal-reporting-table">
        <caption class="sr-only">Clinic work items and recorded activity</caption>
        <thead><tr><th>Record</th><th>Type</th><th>Status</th><th>Provider / payer</th><th>Updated</th></tr></thead>
        <tbody>${pageRows.map(row=>`<tr><th scope="row" data-label="Record">${esc(row.summary)}</th>
          <td data-label="Type">${esc(row.type)}<small>${row.kind==='work'?'Work item':'Activity event'}</small></td>
          <td data-label="Status">${esc(row.status||'Not recorded')}</td>
          <td data-label="Provider / payer">${esc([row.provider,row.payer].filter(Boolean).join(' · ')||'Practice-wide')}</td>
          <td data-label="Updated">${esc(date(row.at))}</td></tr>`).join('')
          || '<tr><td colspan="5" class="internal-empty">No records match your search and filter.</td></tr>'}</tbody>
      </table></div>
      <nav class="internal-pagination" aria-label="Reporting pages">
        <button type="button" data-action="reporting-page" data-id="previous" ${page===0?'disabled':''}>Previous</button>
        <span>Showing ${visibleRows.length?page*pageSize+1:0}–${Math.min((page+1)*pageSize,visibleRows.length)} of ${visibleRows.length}</span>
        <button type="button" data-action="reporting-page" data-id="next" ${page>=pageCount-1?'disabled':''}>Next</button>
      </nav>
    </section>`;
}function support(m,pending){return `<h1>Support</h1><p class="internal-intro">Practice conversations with clear message authors, dates, and replies.</p>${m.actions.filter(a=>a.kind==='support.open').map(a=>act(a,!!pending)).join('')}<div class="internal-thread-list">${m.threads.map(t=>`<article class="internal-thread"><header class="internal-chat-heading"><div><h2>${esc(t.subject)}</h2><p>${esc(t.status)}</p></div><span>${t.messages.length} ${t.messages.length===1?'message':'messages'}</span></header><div class="internal-chat-messages">${t.messages.map(v=>`<div class="internal-chat-message ${v.actorName===m.actor.name?'from-staff':'from-clinic'}"><div class="internal-chat-meta"><strong>${esc(v.actorName)}</strong><time>${esc(date(v.at))}</time></div><p>${esc(v.text)}</p></div>`).join('')||'<p class="internal-muted">No messages yet.</p>'}</div>${t.canReply?`<form class="internal-reply-form" id="staff-support-reply" data-ticket-id="${esc(t.id)}"><label for="reply-${esc(t.id)}">Reply to this conversation</label><textarea id="reply-${esc(t.id)}" name="message" maxlength="2000" rows="3" required placeholder="Write a clear reply…"></textarea><div><small class="internal-muted">Saved to this practice conversation.</small><button class="internal-primary" type="submit">Send reply</button></div><p class="internal-reply-error" role="alert"></p></form>`:'<p class="internal-thread-closed">This conversation is closed.</p>'}${m.actions.filter(a=>a.threadId===t.id).map(a=>act(a,!!pending)).join(' ')}</article>`).join('')||'<p>No conversations in this scope.</p>'}</div>`;}
function application(m,r,pending){const a=m.applications.find(a=>a.id===r.id);if(!a)return '<h1>Application unavailable</h1><p>This context is unavailable to the current account.</p>';return `${link('← Submissions',r,{page:'submissions',id:undefined})}<h1>${esc(a.provider)} · ${esc(a.payer)}</h1><p>${esc(a.state)} · ${esc(a.status)}</p><p>${a.paused?'Future work is paused for this application.':a.readiness.ready?'Current prerequisites are reviewed.':esc(a.readiness.blockers.join(' · '))}</p>${m.actions.filter(x=>x.applicationId===a.id).map(x=>act(x,!!pending)).join(' ')}<h2>Related document work</h2>${m.requirements.filter(x=>x.applicationIds.includes(a.id)).map(x=>link(x.title,r,{page:'documents',id:undefined,requirementId:x.id})).join(' · ')}`;}
function pendingPanel(m,r,pending,recoveryHTML){if(!pending)return '';if(pending.practiceId===m.practice.id)return recoveryHTML;const p=m.choices.find(x=>x.id===pending.practiceId);return `<section class="integration-recovery" role="status"><strong>An earlier save still needs confirmation</strong><p>Its original actor, practice and operation key are retained.</p><button type="button" class="internal-link" data-action="recover">Check saved action</button>${p?link('Return to '+p.name+' for any authorized retry',r,{page:'actions',practiceId:p.id,segment:undefined,status:undefined,requirementId:undefined}):'<p>The original practice is no longer in the available scope. Current permission checks still apply.</p>'}</section>`;}
export function renderInternalWorkspace({workspace,route:r,pending,error='',recoveryHTML='',local=true,list={}}){
 const m=internalModel(workspace);r={...r,practiceId:m.practice.id};
 let content;
 if(r.page==='dashboard')content=dashboard(m,r,pending,list);
 else if(['actions','documents','submissions','followups'].includes(r.page))content=queue(m,r,pending,list);
 else if(r.page==='practices')content=directoryPage(m,r,list); else if(r.page==='reporting')content=reporting(m,list);
 else if(r.page==='support')content=support(m,pending);
 else if(r.page==='configuration'&&m.actor.role==='admin')content='<h1>Practice responsibility</h1><p>Transfer unfinished whole-practice responsibility; completed history and credit remain with the actual actor.</p><button class="internal-primary" type="button" data-action="reassign" '+(pending?'disabled':'')+'>Reassign the whole practice</button>';
 else if(r.page==='application')content=application(m,r,pending);
 else content='<h1>Workspace unavailable</h1>';
 return `<div class="internal-shell"><aside class="internal-sidebar"><a class="internal-brand" href="${esc(href(r,{page:'dashboard',view:undefined}))}">PHORZEN<small>Operations workspace</small></a><nav aria-label="Internal workspace navigation">${m.navigation.map(n=>link(n.label,r,{page:n.page,id:undefined,segment:undefined,status:undefined,requirementId:undefined,view:undefined},n.page===r.page||n.page==='actions'&&['documents','submissions','followups','application'].includes(r.page)?'selected':'')).join('')}</nav><div class="internal-sidebar-bottom"><strong>${esc(m.actor.name)}</strong><small>${esc(m.actor.role)}</small><button class="internal-signout" type="button" data-action="signout">Sign out</button></div></aside><div class="internal-main"><header class="internal-topbar"><span>${local?'Local synthetic workspace':'Synthetic staging workspace'}</span><span>${esc(m.practice.name)} · ${esc(m.practice.timeZone)}</span></header><main id="main" tabindex="-1">${error?`<p class="integration-error" role="alert">${esc(error)}</p>`:''}${pendingPanel(m,r,pending,recoveryHTML)}<div class="internal-practice-switch" aria-label="Authorized practice context">${m.choices.map(p=>link(p.name,r,{practiceId:p.id,id:undefined,requirementId:undefined},p.id===m.practice.id?'selected':'')).join('')}</div>${content}<footer class="internal-footer">Synthetic local workflow. No real documents, external delivery or payer contacts. ${m.actor.role==='staff'?'Whole-practice ownership and exact temporary-task coverage apply.':'Management scope remains server-authorized.'}</footer></main></div></div>`;
}
export function internalReviewContext(action,w){
 if(!['document.approve','document.return'].includes(action?.kind)||w?.data?.actor?.role==='client')return '';
 const r=w.data.requirements.find(r=>r.id===action.requirementId),v=r?.versions.find(v=>v.id===action.targetId);if(!r||!v)return '';
 const scope=w.data.applications.filter(a=>r.applicationIds.includes(a.id)).map(a=>`${a.provider} / ${a.payer} / ${a.state}`).join(' · ');
 const consequence=action.kind==='document.return'?'The decision and earned review are recorded once; an updated-document request is derived for this requirement.':r.purpose==='written-proof'?'This approves the document version only. Exact outcome/effective-scope matching remains required.':r.purpose==='supplement'?'This approves the version and derives the scoped response task when applicable. It does not contact the payer.':'The review task closes; affected readiness, audit/history, client-safe updates and earned reporting derive from the same save.';
 return `<section class="internal-review-context" data-review-version="${esc(v.id)}"><p class="internal-eyebrow">Exact document review</p><h3>${esc(r.title)} · version ${v.number}</h3><p>${esc(v.fileName)}</p><p>${esc(scope||'Practice requirement')}</p><p>Received ${esc(date(v.receivedAt))} · ${esc(v.source==='email'?'Received externally and added by the team':'Portal upload')}</p><p>Uploader ${esc(v.uploaderId)} · on behalf of ${esc(v.onBehalfOfId)}</p><button type="button" class="internal-link" data-action="review-preview" data-id="${esc(v.id)}">View the saved version here</button><pre class="internal-file-preview" data-review-preview hidden></pre><p class="internal-consequence">${esc(consequence)}</p></section>`;
}
export function internalUnavailable(session,message,recoveryHTML=''){return `<main id="main" class="internal-unavailable" tabindex="-1"><h1>Workspace unavailable</h1><p role="alert">${esc(message)}</p>${recoveryHTML}<p>Current authorization is still required for every practice and action.</p><a href="#/internal/dashboard">Open my available workspace</a><button type="button" data-action="signout">Sign out</button><small>${esc(session.actor.name)} · ${esc(session.actor.role)}</small></main>`;}

export const internalReceiptRecovery=pending=>pending?'<section class="integration-recovery" role="status"><strong>Saved-action confirmation is pending</strong><p>The original operation is retained. A receipt check does not reopen practice access.</p><button type="button" class="internal-link" data-action="recover">Check saved action</button></section>':'';
