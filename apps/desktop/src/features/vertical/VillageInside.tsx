/** O que o Bordo empresta à vila por dentro: os mesmos painéis da ficha de projeto. */
import React from 'react';
import type { Project } from '@bordo/domain';
import type { InsideArea, InsideVillage, InsideFolderItem } from '@bordo/atlas';
import { invokeNative, openQuickLook } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';
import { DeliverablesView, SessionsView } from '../core/ProjectsSessionsDeliverablesDiary';
import { ProjectDirection, ProjectEnvironment, ProjectMemory, ProjectTasks } from './ProjectPanels';
import { ProjectFiles } from './ProjectTools';
import { openTask } from './TaskDetail';
import { VillageOverview } from './VillageBoard';
import {
  VillageDeliverables,
  VillageEnvironment,
  VillageFiles,
  VillageMemory,
  VillageSessions,
} from './VillageBoards';

export function VillagePanel({ project, area }: { project: Project; area: InsideArea }) {
  switch (area) {
    case 'projeto':
      return (
        <div className="space-y-4">
          <ProjectDirection project={project} />
          <ProjectTasks project={project} />
        </div>
      );
    case 'sessoes':
      return <SessionsView projectId={project.id} />;
    case 'entregas':
      return <DeliverablesView projectId={project.id} />;
    case 'arquivos':
      return <ProjectFiles project={project} />;
    case 'ambiente':
      return <ProjectEnvironment project={project} />;
    case 'memoria':
      return <ProjectMemory project={project} />;
  }
}

const rootOf = (p: Project & { roots?: string[] }) =>
  p.roots?.[0] ?? (p.root.startsWith('/') ? p.root : undefined);

export const villageInside: InsideVillage = {
  painel: (project, area) => <VillagePanel project={project} area={area} />,
  quadro: (project, area, vila) => {
    switch (area) {
      case 'projeto':
        return (
          <VillageOverview
            project={project}
            waiting={vila.espera}
            days={vila.dias}
            onChat={vila.abreSessao}
          />
        );
      case 'sessoes':
        return (
          <VillageSessions
            project={project}
            waiting={vila.espera}
            days={vila.dias}
            onChat={vila.abreSessao}
          />
        );
      case 'entregas':
        return <VillageDeliverables project={project} />;
      case 'arquivos':
        return <VillageFiles project={project} />;
      case 'ambiente':
        return <VillageEnvironment project={project} />;
      case 'memoria':
        return <VillageMemory project={project} />;
    }
  },
  pasta: async (project) => {
    const path = rootOf(project);
    if (!path) return null;
    const r = await invokeNative<{ rows?: InsideFolderItem[]; error?: string }>('listFolder', {
      path,
      details: true,
    });
    if (!r?.rows) throw new Error(r?.error ?? 'Pasta indisponível.');
    return r.rows;
  },
  capa: async (path) =>
    (await invokeNative<{ dataUrl?: string }>('thumbnail', { path }, 9000))?.dataUrl ?? null,
  // a sessão abre no painel ao lado, sem sair da vila
  sessao: (uid) => void useBordoStore.getState().selectSessionDetail(uid, false, false, true),
  tarefa: (id) => openTask(id),
  arquivo: (path) => openQuickLook(path),
  projeto: (projectId) => useBordoStore.getState().navigate('project', { projectId }),
};
