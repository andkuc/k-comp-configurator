// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #214 The project charter: what somebody types into a field stands in the project, in the version for the printer, on the second
// page and in the hours of the team.
import { beforeEach, describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { clearProposal } from '../store/project';
import { openProjectCharter } from '../ui/charter';
import { openPrintStopSheet } from '../ui/modals/labsheet';
import { byId, startApp, type } from './helpers/project-app';
import { state } from './helpers/project-state';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const sheet = (): HTMLElement => byId<HTMLElement>('printSheet');
const one = <T extends Element = HTMLElement>(selector: string): T => sheet().querySelector<T>(selector)!;
const textOf = (selector: string): string | undefined => sheet().querySelector(selector)?.textContent ?? undefined;
const field = (name: string): Field => one<Field>(`[data-ch-field="${name}"]`);
const step = (idx: number, name: string): Field => one<Field>(`[data-wp-idx="${idx}"][data-wp-field="${name}"]`);
const printed = (name: string): string | undefined => textOf(`[data-ch-print="${name}"]`);
const printedStep = (idx: number, name: string): string | undefined => textOf(`[data-wp-print="${idx}:${name}"]`);
const hours = (): string => textOf('#charterHoursSummary')!.replace(/\s+/g, ' ').trim();
const fill = (el: Field, value: string): void => type(el as HTMLInputElement, value);

beforeEach(async () => {
  await startApp();
  clearProposal();
  openProjectCharter();
});

describe('#214 the fields of the charter', () => {
  const ON_PAGE_2 = ['schoolYear', 'className', 'teamName', 'date', 'student1', 'student2'];
  const TEXTS = [...ON_PAGE_2, 'slogan', 'userStories', 'functionalScope', 'boardMods'] as const;

  it.each(TEXTS)('%s', (name) => {
    fill(field(name), 'Ada & Bob');
    expect(state.proposal).toMatchObject({ [name]: 'Ada & Bob' });
    expect(printed(name)).toBe('Ada & Bob');
    expect(textOf(`[data-p2-sync="${name}"]`)).toBe(ON_PAGE_2.includes(name) ? 'Ada & Bob' : undefined);

    fill(field(name), '  ');
    expect(state.proposal).toMatchObject({ [name]: '  ' });
    expect(printed(name)).toBe('—');
  });

  it('there is no other one', () => {
    expect([...sheet().querySelectorAll<HTMLElement>('[data-ch-field]')].map((el) => el.dataset.chField).sort()).toEqual([...TEXTS].sort());
  });

  it('an empty charter has lines to write on, and the date of today', () => {
    expect([printed('className'), printed('student1'), printed('slogan')]).toEqual(['_______________', '_______________________', '—']);
    expect([printed('date'), state.proposal.date]).toEqual([(field('date') as HTMLInputElement).placeholder, '']);
  });

  it('the name of the project', () => {
    const name = one<HTMLInputElement>('#charterProjectNameInput');
    fill(name, 'Weather <b>Station</b>');
    expect([state.projectName, textOf('#charterProjectNamePrint')]).toEqual(['Weather <b>Station</b>', 'Weather <b>Station</b>']);
    fill(name, ' ');
    expect(textOf('#charterProjectNamePrint')).toBe(t('print.kpiUntitled'));
  });
});

describe('#214 the plan of the sprint', () => {
  it('goal and hours of a work package', () => {
    fill(step(2, 'goal'), 'Read the sensor');
    fill(step(2, 'hours'), '2.5');
    expect(state.proposal.workPackages[2]).toEqual({ goal: 'Read the sensor', hours: '2.5', who: 'S1' });
    expect([printedStep(2, 'goal'), printedStep(2, 'hours')]).toEqual(['Read the sensor', '2.5 h']);
    fill(step(2, 'goal'), '');
    fill(step(2, 'hours'), '');
    expect([printedStep(2, 'goal'), printedStep(2, 'hours')]).toEqual(['—', '___ h']);
  });

  it('who does it: the names of the students stand in the choice, in the print and in the hours', () => {
    const choice = (idx: number): string[] => [...(step(idx, 'who') as HTMLSelectElement).options].map((o) => o.textContent!);
    expect(choice(0)).toEqual([t('charter.whoS1'), t('charter.whoS2'), t('charter.whoBoth')]);
    expect([0, 1, 4].map((idx) => printedStep(idx, 'who'))).toEqual([t('charter.whoS1'), t('charter.whoS2'), t('charter.whoBoth')]);

    fill(field('student1'), ' Ada ');
    fill(field('student2'), 'Bob');
    expect(choice(0)).toEqual(['S1: Ada', 'S2: Bob', t('charter.whoBoth')]);
    expect([0, 1, 4].map((idx) => printedStep(idx, 'who'))).toEqual(['Ada', 'Bob', t('charter.whoBoth')]);

    fill(step(4, 'who'), 'S2');
    expect([state.proposal.workPackages[4].who, printedStep(4, 'who')]).toEqual(['S2', 'Bob']);
    fill(step(1, 'who'), 'BOTH');
    expect(printedStep(1, 'who')).toBe(t('charter.whoBoth'));

    openProjectCharter();
    expect(choice(0)).toEqual(['S1: Ada', 'S2: Bob', t('charter.whoBoth')]);
    expect([0, 1, 4].map((idx) => printedStep(idx, 'who'))).toEqual(['Ada', t('charter.whoBoth'), 'Bob']);
    expect((step(4, 'who') as HTMLSelectElement).value).toBe('S2');

    fill(field('student1'), '');
    expect([choice(0)[0], printedStep(0, 'who')]).toEqual([t('charter.whoS1'), t('charter.whoS1')]);
  });

  it('the hours of the team are added up at once, more than 10 in one package stand out', () => {
    fill(field('student1'), 'Ada');
    fill(step(0, 'hours'), '12');
    fill(step(1, 'hours'), '3');
    fill(step(4, 'hours'), '1.5');
    expect(hours()).toContain(`Ada: 12 h ${t('charter.whoS2')}: 3 h ${t('charter.whoBoth')}: 1.5 h ${t('charter.totalHours')}: 16.5 h (18 P-h)`);
    expect(hours()).toContain(t('charter.wpOver10h', { list: '#1' }));
    fill(step(0, 'who'), 'S2');
    expect(hours()).toContain(`Ada: 0 h ${t('charter.whoS2')}: 15 h`);
    fill(step(0, 'hours'), '2');
    expect(hours()).not.toContain('⚠');
  });
});

describe('#214 the sheet', () => {
  it('the second page is there when somebody wants it', () => {
    const box = one<HTMLInputElement>('#chkCharterPart2');
    const shown = (): boolean => !one('#charterPart2Box').classList.contains('hidden');
    expect(shown()).toBe(false);
    for (const wanted of [true, false]) {
      box.checked = wanted;
      box.dispatchEvent(new Event('change'));
      expect([state.proposal.includeGrading, shown()]).toEqual([wanted, wanted]);
    }
  });

  it('can be emptied', () => {
    fill(field('teamName'), 'Team Alpha');
    fill(step(0, 'goal'), 'Blink');
    one('#btnCharterReset').click();
    expect([state.proposal.teamName, state.proposal.workPackages[0].goal]).toEqual(['', '']);
    expect([(field('teamName') as HTMLInputElement).value, (step(0, 'goal') as HTMLInputElement).value]).toEqual(['', '']);
    fill(field('teamName'), 'Team Beta');
    expect(state.proposal.teamName).toBe('Team Beta');
  });

  it('says what it is, as the lab sheet does in the same window', () => {
    const shown = (): unknown[] => [
      byId('printModalHeading').textContent, byId('printModalSubtitle').textContent,
      ...['btnPrintTabLab', 'btnPrintTabCharter'].map((id) => byId(id).classList.contains('active')), byId('btnPrintShareLink').classList.contains('hidden')
    ];
    const charter = [t('charter.modalTitle'), t('charter.modalSubtitle'), false, true, false];
    expect(shown()).toEqual(charter);
    openPrintStopSheet();
    expect(shown().slice(2)).toEqual([true, false, true]);
    openProjectCharter();
    expect(shown()).toEqual(charter);
    expect(byId('printModal').classList.contains('hidden')).toBe(false);
  });
});
