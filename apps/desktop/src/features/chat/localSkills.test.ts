import { afterEach, expect, it, vi } from 'vitest';
import type { BordoDataset, Project, SkillItem } from '@bordo/domain';
import * as bridge from '../../bridge/client';
import { skillsFor } from './turns';
import { executeLocalSkill, skillDestination } from './localSkills';

const project = { root: '/projects/alpha', id: 'alpha' } as Project;
const local = {
  name: 'revisar',
  origin: 'Claude',
  scope: 'project',
  path: project.root + '/.claude/skills/revisar/SKILL.md',
  compatibleWith: ['Claude'],
} as SkillItem;
const globalSkill = {
  ...local,
  path: '/home/.agents/skills/revisar/SKILL.md',
  scope: 'global',
  origin: 'Shared',
  compatibleWith: ['Claude', 'Hermes'],
} as SkillItem;
const data = {
  projects: [project],
  sessions: [{ uid: 's1', projectId: project.id }],
  skills: [globalSkill, local],
} as unknown as BordoDataset;
afterEach(() => { vi.restoreAllMocks(); });

it('a variante local tem precedência e não permite trocar de cliente por homonímia', () => {
  expect(skillsFor(data, [project], ['Claude'])).toEqual([local]);
  expect(skillsFor(data, [project], ['Hermes'])).toEqual([]);
  expect(skillsFor(data, [project], ['Claude', 'Hermes'])).toEqual([]);
  expect(skillsFor(data, [], ['Hermes'])).toEqual([globalSkill]);
  expect(skillsFor(data, [{ ...project, private: true }], ['Claude'])).toEqual([]);
  expect(skillsFor({ ...data, skills: [{ ...globalSkill, name: 'ao-teste' }] }, [], ['Claude'])).toEqual([]);
});
it('recusa fonte de outro projeto e não declara sucesso se o caminho relido diferir', async () => {
  const call = vi
    .spyOn(bridge, 'invokeNative')
    .mockResolvedValue({ ok: true, result: { id: 'x', checks: [{}], path: '/outro/SKILL.md' } });
  const args = { projectId: 'alpha', name: 'ensaio', sessionUids: ['s1'] };
  expect(skillDestination(data, args)).toBe('/projects/alpha/.agents/skills/ensaio/SKILL.md');
  await expect(
    executeLocalSkill({ op: 'createLocalSkill', args: { ...args, sessionUids: ['s2'] } }, data),
  ).rejects.toThrow('origem');
  expect(call).not.toHaveBeenCalled();
  await expect(executeLocalSkill({ op: 'createLocalSkill', args }, data)).rejects.toThrow('confirmar');
});
