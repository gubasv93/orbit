import {acceptSignupTerms} from './legal-fixtures';
import {test,expect,type BrowserContext,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {projectData} from '../fixtures';
import type {Workspace} from '../../src/lib/schema';
import {setRoadmapFilter} from './filters';

test.skip(process.env.ORBIT_E2E_AUTH!=='1','Requires the disposable real-auth backend.');
const origin=process.env.E2E_BASE_URL||'http://localhost:3000';let context:BrowserContext;
function workspace():Workspace{
 const data=projectData();Object.assign(data.settings,{autoShiftDependencies:false,observeHolidays:true,dependencyGapDays:0,dependencyGapUnit:'calendar',dependencyShiftPolicy:'push',showDependencyWarnings:true});data.tasks[0].roleId='r1';Object.assign(data.tasks[0],{title:'Configure suggestion categories',effort:6,manualEnd:'2026-11-06'});
 data.roles.push({id:'front',name:'Frontend Developer',platform:'Frontend'});data.people.push({...data.people[0],id:'uFront',name:'Casey UI',firstName:'Casey',lastName:'UI',roleId:'front',role:'Frontend Developer',platform:'Frontend'});
 data.features.push({...data.features[0],id:'f2',title:'Collapsed epic',collapsed:true},{...data.features[0],id:'empty',title:'Empty epic'});
 data.tasks.push({...data.tasks[0],id:'t2',title:'Backend review',effort:1,manualEnd:undefined,dependsOn:['t1']},{...data.tasks[0],id:'t3',title:'Frontend screen',roleId:'front',platform:'Frontend',assignee:'uFront',effort:2,manualEnd:undefined},{...data.tasks[0],id:'t4',featureId:'f2',title:'Hidden frontend',roleId:'front',platform:'Frontend',assignee:'uFront',effort:1,manualEnd:undefined,dependsOn:['t1','t3']});
 data.meetings=[{id:'daily',title:'Daily',recurrence:'workdays',weekday:1,interval:1,nth:1,startDate:'2026-10-26',endDate:'',startTime:'09:00',duration:30,allTeam:true,attendees:[],enabled:true}];data.holidays=[{date:'2026-10-28',name:'Holiday'}];data.milestones=[{id:'m1',title:'Release',date:'2026-11-20',color:'#7769e6',featureIds:['f1','f2']}];
 return {version:1,activeId:'bulk-project',preferences:{scale:'day',sidebarHidden:true},projects:[{id:'bulk-project',name:'Bulk selection checks',onboardingStep:0,data}]};
}
async function snapshot(){return (await context.request.get('/api/workspace')).json();}
async function replace(value:Workspace){const current=await snapshot();expect((await context.request.put('/api/workspace',{headers:{Origin:origin},data:{revision:current.revision,workspace:value}})).status()).toBe(200);}
async function ready(page:Page){await expect(page.locator('.gantt-canvas')).toBeVisible();await expect(page.locator('.save-bar [role=status]')).toHaveText('Saved to cloud');}
const row=(page:Page,kind:'task'|'feature',id:string)=>page.locator(`[data-row-select="${kind}"][data-id="${id}"]`);
const selection=(page:Page)=>page.getByRole('region',{name:'Roadmap selection',exact:true});
const review=(page:Page)=>page.getByRole('dialog',{name:'Delete selected items?',exact:true});

test.describe.serial('readable captions and roadmap bulk selection',()=>{
 test.beforeAll(async({browser})=>{context=await browser.newContext();const page=await context.newPage(),password='Orbit9'+randomUUID();await page.goto('/signup');await page.getByLabel('First name',{exact:true}).fill('Test');await page.getByLabel('Last name',{exact:true}).fill('User');await page.getByLabel('Email address').fill(`orbit-bulk-${randomUUID()}@example.com`);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByLabel('Confirm password').fill(password);await acceptSignupTerms(page); await page.getByRole('button',{name:'Create account',exact:true}).click();await expect(page).toHaveURL(/\/app$/);await page.close();});
 test.afterAll(async()=>{await context?.close();});

 test('selects work items with Ctrl and Command clicks, keeps regular clicks for details, then reviews and deletes only selected items',async()=>{
  const value=workspace();value.projects.push({...structuredClone(value.projects[0]),id:'other-project',name:'Other project'});await replace(value);const page=await context.newPage();await page.goto('/app');await ready(page);const before=await snapshot();
  await page.screenshot({path:'test-results/readable-bar-captions.png',fullPage:true});await expect(page.getByRole('button',{name:'Select items',exact:true})).toHaveCount(0);await expect(selection(page)).toHaveCount(0);
  await page.locator('[data-row-task=t1] .work-name strong').click({modifiers:['Control']});await expect(row(page,'task','t1')).toBeChecked();await page.locator('.task-bar[data-task=t2]').click({modifiers:['Meta']});await expect(row(page,'task','t2')).toBeChecked();await expect(selection(page)).toContainText('2 sub-items selected');await expect(page.locator('.drawer')).toHaveCount(0);
  await page.locator('.task-bar[data-task=t3]').click();await expect(page.locator('.drawer')).toBeVisible();await expect(row(page,'task','t3')).not.toBeChecked();await page.keyboard.press('Escape');await expect(selection(page)).toContainText('2 sub-items selected');expect((await snapshot()).workspace).toEqual(before.workspace);
  await page.getByRole('button',{name:'Delete selected',exact:true}).click();await expect(review(page).getByRole('list',{name:'Items to delete'}).locator('li')).toHaveCount(2);await expect(review(page)).toContainText('Configure suggestion categories');await expect(review(page)).not.toContainText('Hidden frontend');await review(page).getByRole('button',{name:'Cancel',exact:true}).click();await expect(row(page,'task','t1')).toBeChecked();await expect(row(page,'task','t2')).toBeChecked();expect((await snapshot()).workspace).toEqual(before.workspace);
  await page.getByRole('button',{name:'Delete selected',exact:true}).click();await review(page).getByRole('button',{name:'Delete 2 items',exact:true}).click();await ready(page);await expect(selection(page)).toHaveCount(0);const saved=(await snapshot()).workspace;
  expect(saved.projects[0].data.tasks).toEqual([before.workspace.projects[0].data.tasks[2],{...before.workspace.projects[0].data.tasks[3],dependsOn:['t3']}]);expect(saved.projects[0].data.features).toEqual(before.workspace.projects[0].data.features);expect(saved.projects[1]).toEqual(before.workspace.projects[1]);await page.reload();await ready(page);expect((await snapshot()).workspace).toEqual(saved);await page.close();
 });

 test('selects only visible work items by filter, but explicitly selected epics include hidden and collapsed children in the review',async()=>{
  test.setTimeout(90000);await replace(workspace());const page=await context.newPage();await page.goto('/app');await ready(page);await page.getByRole('button',{name:'Filter by platform',exact:true}).click();await page.locator('.roadmap-filter-popover').getByRole('checkbox',{name:'Backend',exact:true}).check();await page.locator('.roadmap-filter-popover').getByRole('button',{name:'Done',exact:true}).click();await page.locator('[data-row-task=t1] .status-circle').click({modifiers:['Control']});await page.getByRole('button',{name:'Select visible sub-items',exact:true}).click();await expect(selection(page)).toContainText('2 sub-items selected');await expect(row(page,'feature','f1')).not.toBeChecked();await expect(row(page,'task','t3')).toHaveCount(0);await page.getByRole('button',{name:'Clear',exact:true}).click();await expect(selection(page)).toHaveCount(0);await expect(page.locator('[data-row-select]')).toHaveCount(0);
  await page.locator('[data-row-task=t1] .work-name').click({modifiers:['Meta']});await page.locator('[data-row-feature=f1] .work-name').click({modifiers:['Control']});await expect(row(page,'task','t1')).toBeChecked();await expect(row(page,'task','t1')).toBeEnabled();await expect(selection(page)).toContainText('1 work item · 1 sub-item selected');await page.getByRole('button',{name:'Delete selected',exact:true}).click();await expect(review(page)).toContainText('Frontend screen');await expect(review(page).getByRole('button',{name:'Delete 4 items',exact:true})).toBeEnabled();await review(page).getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();await row(page,'feature','f2').check();await expect(row(page,'task','t4')).toHaveCount(0);await expect(selection(page)).toContainText('2 work items · 1 sub-item selected');
  for(const width of [375,320]){await page.setViewportSize({width,height:812});expect(await selection(page).evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);expect(await page.locator('.timeline-toolbar').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:`test-results/bulk-selection-${width}.png`,fullPage:true});}
  await page.getByRole('button',{name:'Delete selected',exact:true}).click();await expect(review(page).getByRole('list',{name:'Items to delete'}).locator('li')).toHaveCount(6);await expect(review(page)).toContainText('Hidden frontend');expect(await review(page).evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);await page.screenshot({path:'test-results/bulk-delete-review-mobile.png',fullPage:true});await review(page).getByRole('button',{name:'Delete 6 items',exact:true}).click();await ready(page);
  const data=(await snapshot()).workspace.projects[0].data;expect(data.features.map((f:{id:string})=>f.id)).toEqual(['empty']);expect(data.tasks).toEqual([]);expect(data.milestones[0].featureIds).toEqual([]);await page.reload();await ready(page);await expect(selection(page)).toHaveCount(0);await expect(page.getByText('Empty epic',{exact:true})).toBeVisible();await page.close();
 });

 test('changes statuses of explicitly selected items in one save and preserves dates and estimates',async()=>{
  const value=workspace(),data=value.projects[0].data;
  value.preferences.page='timeline';
  Object.assign(data.features[0],{status:'progress',manualEnd:'2026-11-09',manualEndFraction:.5,effortOverride:8.5});
  Object.assign(data.tasks[0],{status:'progress',manualEndFraction:.5,remaining:2.5});
  value.projects.push({...structuredClone(value.projects[0]),id:'other-project',name:'Other project'});
  await replace(value);
  const page=await context.newPage();
  await page.clock.install({time:new Date('2026-11-02T12:00:00Z')});
  await page.goto('/app');
  await ready(page);
  const before=await snapshot();
  const epic=page.locator('[data-row-feature=f1] .work-name');
  const child=page.locator('.task-bar[data-task=t1]');
  const deselected=page.locator('[data-row-task=t2] .work-name');
  await epic.click({modifiers:['Control']});
  await expect(row(page,'task','t1')).not.toBeChecked();
  await child.click({modifiers:['Meta']});
  await expect(row(page,'task','t1')).toBeChecked();
  await deselected.click({modifiers:['Control']});
  await expect(row(page,'task','t2')).toBeChecked();
  await deselected.click({modifiers:['Meta']});
  await expect(row(page,'task','t2')).not.toBeChecked();
  await page.locator('[data-row-feature=f2] .work-name').click({modifiers:['Control']});
  await expect(row(page,'task','t4')).toHaveCount(0);
  await expect(selection(page)).toContainText('2 work items · 1 sub-item selected');

  const changeStatus=selection(page).getByRole('button',{name:'Change status',exact:true});
  const dialog=page.getByRole('dialog',{name:'Change status',exact:true});
  const status=dialog.getByLabel('Status',{exact:true});
  const apply=dialog.getByRole('button',{name:'Apply',exact:true});
  await changeStatus.click();
  await expect(status).toHaveValue('');
  await expect(apply).toBeDisabled();
  await status.selectOption('done');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(row(page,'feature','f1')).toBeChecked();
  await expect(row(page,'task','t1')).toBeChecked();
  expect(await snapshot()).toEqual(before);

  await changeStatus.click();
  await status.selectOption('done');
  await apply.click();
  await expect(dialog).toHaveCount(0);
  await expect(selection(page)).toHaveCount(0);
  const expected=structuredClone(before.workspace) as Workspace;
  const updated=expected.projects[0].data;
  updated.features[0].status='done';
  updated.features[1].status='done';
  Object.assign(updated.tasks[0],{status:'done',completedDate:updated.tasks[0].manualEnd});
  await expect.poll(async()=>(await snapshot()).workspace).toEqual(expected);
  await ready(page);
  expect((await snapshot()).revision).toBe(before.revision+1);

  await page.reload();
  await ready(page);
  await expect(page.locator('[data-feature-status=f1]')).toHaveText('Done');
  await expect(page.locator('[data-feature-status=f2]')).toHaveText('Done');
  await page.locator('[data-row-task=t1] .work-name').click();
  await expect(page.locator('#taskStatus')).toHaveValue('done');
  expect((await snapshot()).workspace).toEqual(expected);
  await page.close();
 });

 test('supports keyboard selection, exits with Escape and clears selection when switching projects with matching row IDs',async()=>{
  const value=workspace();value.projects.push({...structuredClone(value.projects[0]),id:'other-project',name:'Other project'});await replace(value);const page=await context.newPage();await page.goto('/app');await ready(page);const before=(await snapshot()).workspace.projects;
  await page.locator('.task-bar[data-task=t1]').focus();await page.keyboard.press('Control+Space');await expect(row(page,'task','t1')).toBeChecked();await expect(row(page,'task','t1')).toBeFocused();await page.keyboard.press('Space');await expect(selection(page)).toHaveCount(0);await expect(page.locator('[data-row-drag=task][data-id=t1]')).toBeFocused();
  await page.locator('.task-bar[data-task=t1]').focus();await page.keyboard.press('Meta+Enter');await expect(row(page,'task','t1')).toBeChecked();await page.locator('.feature-bar[data-feature=f1]').focus();await page.keyboard.press('Control+Enter');await expect(row(page,'feature','f1')).toBeChecked();await page.keyboard.press('Escape');await expect(selection(page)).toHaveCount(0);expect((await snapshot()).workspace.projects).toEqual(before);
  await page.locator('.task-bar[data-task=t1]').click({modifiers:['Control']});if(await page.getByRole('button',{name:'Show sidebar',exact:true}).isVisible())await page.getByRole('button',{name:'Show sidebar',exact:true}).click();await page.locator('.project-trigger').click();await page.locator('.project-pick-row').filter({hasText:'Other project'}).getByRole('button',{name:'Open project',exact:false}).click();await ready(page);await expect(selection(page)).toHaveCount(0);await expect(page.locator('[data-row-select]')).toHaveCount(0);expect((await snapshot()).workspace.projects).toEqual(before);await page.close();
 });

 test('unselects the last row with either modifier, never drags on modifier clicks and leaves row controls usable',async()=>{
  await replace(workspace());const page=await context.newPage();await page.goto('/app');await ready(page);const before=await snapshot();
  for(const modifier of ['Control','Meta'] as const){
   await page.locator('.feature-bar[data-feature=f1]').click({modifiers:[modifier]});await expect(row(page,'feature','f1')).toBeChecked();await page.locator('.feature-bar[data-feature=f1]').click({modifiers:[modifier]});await expect(selection(page)).toHaveCount(0);
   await page.locator('.task-bar[data-task=t1]').click({modifiers:[modifier]});await expect(row(page,'task','t1')).toBeChecked();await page.locator('.task-bar[data-task=t1]').click({modifiers:[modifier]});await expect(selection(page)).toHaveCount(0);await expect(page.locator('[data-row-select]')).toHaveCount(0);await expect(page.locator('.drawer')).toHaveCount(0);
  }
  const bar=page.locator('.task-bar[data-task=t1]'),bounds=await bar.boundingBox();if(!bounds)throw new Error('Missing task bar');await page.keyboard.down('Control');await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width/2+36,bounds.y+bounds.height/2,{steps:5});await page.mouse.up();await page.keyboard.up('Control');await expect(row(page,'task','t1')).toBeChecked();expect((await snapshot()).workspace).toEqual(before.workspace);expect((await snapshot()).revision).toBe(before.revision);await page.keyboard.press('Escape');await expect(selection(page)).toHaveCount(0);
  await page.locator('[data-row-task=t1] .more-button').click({modifiers:['Control']});await expect(page.locator('.drawer')).toBeVisible();await expect(selection(page)).toHaveCount(0);await page.keyboard.press('Escape');await page.locator('.task-bar[data-task=t1]').click();await expect(page.locator('.drawer')).toBeVisible();await expect(selection(page)).toHaveCount(0);expect((await snapshot()).workspace).toEqual(before.workspace);await page.close();
 });

 test('each roadmap filter expands matching work items without saving their filtered collapse state',async()=>{
  await replace(workspace());
  const page=await context.newPage();
  await page.goto('/app');
  await ready(page);
  const before=await snapshot();
  const collapsedTask=page.locator('[data-row-task=t4]');
  const toggle=page.locator('[data-row-feature=f2] [data-action=collapse]');
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(collapsedTask).toHaveCount(0);

  for(const [kind,option] of [['people','Casey UI'],['roles','Frontend Developer'],['platforms','Frontend']] as const){
   await setRoadmapFilter(page,kind,[option]);
   await expect(toggle).toHaveAttribute('aria-expanded','true');
   await expect(collapsedTask).toBeVisible();
   await expect(page.locator('[data-row-task=t3]')).toBeVisible();
   await expect(page.locator('[data-row-task=t1]')).toHaveCount(0);
   await toggle.click();
   await expect(toggle).toHaveAttribute('aria-expanded','false');
   await expect(collapsedTask).toHaveCount(0);
   await setRoadmapFilter(page,kind,[option]);
   await expect(collapsedTask).toBeVisible();
   await page.getByRole('button',{name:'Clear filters',exact:true}).click();
   await expect(toggle).toHaveAttribute('aria-expanded','false');
   await expect(collapsedTask).toHaveCount(0);
  }

  expect(await snapshot()).toEqual(before);
  await page.close();
 });
});
