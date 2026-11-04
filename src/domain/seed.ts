import type { State } from './model.js';
export function syntheticSeed(): State {
  return {
    schemaVersion: 1, revision: 0, serial: 100,
    identities: [
      {id:'client-avery',name:'Avery · synthetic client',role:'client',practiceIds:['p1']},
      {id:'staff-maya',name:'Maya · practice owner',role:'staff',practiceIds:['p1']},
      {id:'staff-noah',name:'Noah · other staff',role:'staff',practiceIds:['p2']},
      {id:'supervisor-jules',name:'Jules · designated supervisor',role:'supervisor',designated:true,practiceIds:['p1','p2']},
      {id:'admin-robin',name:'Robin · local admin',role:'admin',practiceIds:['p1','p2']},
      {id:'client-other',name:'Other practice · synthetic client',role:'client',practiceIds:['p2']}
    ],
    practices: [
      {id:'p1',name:'Avery Family Care · fictional',ownerId:'staff-maya',clientId:'client-avery',ownerOnLeave:false,timeZone:'America/Chicago'},
      {id:'p2',name:'Cedar Care · fictional',ownerId:'staff-noah',clientId:'client-other',ownerOnLeave:false,timeZone:'America/New_York'}
    ],
    applications: [
      {id:'app-avery-united',practiceId:'p1',provider:'Avery Chen',payer:'UnitedHealthcare',state:'Texas',status:'Pending',hold:false,conditionsMet:true},
      {id:'app-jordan-aetna',practiceId:'p1',provider:'Jordan Ellis',payer:'Aetna',state:'Texas',status:'Pending',hold:false,conditionsMet:true},
      {id:'app-cedar',practiceId:'p2',provider:'Taylor Reed',payer:'Example Health',state:'New York',status:'Pending',hold:false,conditionsMet:true}
    ],
    requirements: [
      {id:'req-w9',practiceId:'p1',title:'Current W-9',applicationIds:['app-avery-united'],cycle:1,taskId:'task-w9'},
      {id:'req-license',practiceId:'p1',title:'Texas license',applicationIds:['app-avery-united'],cycle:1,taskId:'task-license'},
      {id:'req-jordan',practiceId:'p1',title:'Jordan’s current W-9',applicationIds:['app-jordan-aetna'],cycle:1,taskId:'task-jordan'},
      {id:'req-cedar',practiceId:'p2',title:'Practice W-9',applicationIds:['app-cedar'],cycle:1,taskId:'task-cedar'}
    ],
    versions: [{id:'version-license-1',number:1,requirementId:'req-license',originRequirementId:'req-license',fileName:'synthetic-texas-license.txt',blobId:'blob-license-1',source:'portal',receivedAt:'2026-10-27T12:00:00.000Z',uploadedAt:'2026-10-27T12:00:00.000Z',uploaderId:'client-avery',onBehalfOfId:'client-avery',status:'approved',valid:true,reviewerId:'staff-maya',reviewedAt:'2026-10-27T13:00:00.000Z'}],
    blobs:[{id:'blob-license-1',content:'SYNTHETIC FIXTURE — NOT A REAL LICENSE',digest:'seed-fixture',synthetic:true}],
    tasks: [
      {id:'task-w9',practiceId:'p1',requirementId:'req-w9',title:'Provide current W-9',kind:'document',status:'open',ownerId:'staff-maya'},
      {id:'task-license',practiceId:'p1',requirementId:'req-license',title:'Review Texas license',kind:'review',status:'complete',ownerId:'staff-maya',completedBy:'staff-maya',completedAt:'2026-10-27T13:00:00.000Z'},
      {id:'task-jordan',practiceId:'p1',requirementId:'req-jordan',title:'Provide Jordan’s W-9',kind:'document',status:'open',ownerId:'staff-maya'},
      {id:'task-cedar',practiceId:'p2',requirementId:'req-cedar',title:'Provide W-9',kind:'document',status:'open',ownerId:'staff-noah'}
    ],
    coverage:[],
    events:[{id:'event-license-review',practiceId:'p1',actorId:'staff-maya',type:'document.reviewed',occurredAt:'2026-10-27T13:00:00.000Z',recordedAt:'2026-10-27T13:00:00.000Z',summary:'Texas license reviewed and approved.',clientVisible:true,requirementId:'req-license',details:{versionId:'version-license-1',synthetic:true},credit:'review'}],
    notices:[],reminders:[{id:'reminder-w9',practiceId:'p1',requirementId:'req-w9',cycle:1,state:'scheduled',schedule:'Admin company schedule · local simulation only'}],threads:[],receipts:{},effects:[],failureReports:[],
    settings:{taskDistribution:false,delivery:'local-simulation',reminderSchedule:'Admin company schedule · local simulation only',supportCalendar:{timeZone:'America/Chicago',weekdays:[1,2,3,4,5],openMinute:540,closeMinute:1020,holidays:['2026-12-25'],response:{value:4,unit:'hours'}}}
  };
}
