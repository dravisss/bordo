import React, { useState } from 'react';
import { Check, ChevronDown, Folder, Globe, ShieldAlert, X } from 'lucide-react';
import type { Access, ChatRoom, Project } from '@bordo/domain';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function ProjectScopePicker({
  room,
  selectedProjects,
  allProjects,
  disabled,
  onPatch,
}: {
  room: ChatRoom;
  selectedProjects: Project[];
  allProjects: Project[];
  disabled?: boolean;
  onPatch: (patch: Partial<ChatRoom>) => void;
}) {
  const [open, setOpen] = useState(false);

  const setProjectIds = (ids: string[]) =>
    onPatch({ scopeMode: ids.length ? 'projects' : 'all', projectIds: ids });

  const toggleProject = (id: string) => {
    const active = room.projectIds.includes(id);
    setProjectIds(active ? room.projectIds.filter((x) => x !== id) : [...room.projectIds, id]);
  };

  const pinned = allProjects.filter((p) => p.pinned);
  const others = allProjects.filter((p) => !p.pinned);
  const local = selectedProjects.length === 1 && selectedProjects[0]!.root.startsWith('/');

  return (
    <div className="flex flex-wrap items-center gap-1.5 pb-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label="Escopo da conversa"
            className={cn(
              'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50',
              selectedProjects.length > 0
                ? 'border-moss/35 bg-moss-wash/70 text-foreground hover:bg-moss-wash'
                : 'border-border bg-paper text-ink-soft hover:bg-paper-hover hover:text-foreground',
            )}
          >
            {selectedProjects.length > 0 ? (
              <Folder className="w-3.5 h-3.5 text-moss-text shrink-0" />
            ) : (
              <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            )}
            <span className="truncate max-w-[160px]">
              {selectedProjects.length === 0
                ? 'Todo o Bordo'
                : selectedProjects.length === 1
                  ? selectedProjects[0]!.name
                  : `${selectedProjects.length} projetos`}
            </span>
            <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="start"
          side="top"
          sideOffset={8}
          className="w-[310px] p-0 border-border bg-popover text-popover-foreground shadow-lg"
        >
          <Command>
            <CommandInput placeholder="Buscar projeto ou pasta…" aria-label="Filtrar projetos" />
            <CommandList className="max-h-[260px]">
              <CommandEmpty>Nenhum projeto encontrado.</CommandEmpty>
              <CommandGroup heading="Escopo global">
                <CommandItem
                  value="todo-o-bordo global"
                  onSelect={() => {
                    setProjectIds([]);
                    setOpen(false);
                  }}
                  className="cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="flex-1 truncate">Todo o Bordo</span>
                  {room.projectIds.length === 0 && <Check className="w-3.5 h-3.5 text-moss-text" />}
                </CommandItem>
              </CommandGroup>

              {pinned.length > 0 && (
                <>
                  <CommandSeparator />
                  <CommandGroup heading="Fixados">
                    {pinned.map((p) => {
                      const active = room.projectIds.includes(p.id);
                      return (
                        <CommandItem
                          key={p.id}
                          value={`${p.name} ${p.root}`}
                          onSelect={() => toggleProject(p.id)}
                          className="cursor-pointer"
                        >
                          <Folder className="w-3.5 h-3.5 text-moss-text shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[12.5px] font-medium">{p.name}</div>
                            <div className="truncate text-[10.5px] text-muted-foreground font-mono">
                              {p.root}
                            </div>
                          </div>
                          {active && <Check className="w-3.5 h-3.5 text-moss-text shrink-0" />}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </>
              )}

              {others.length > 0 && (
                <>
                  <CommandSeparator />
                  <CommandGroup heading="Todos os projetos">
                    {others.map((p) => {
                      const active = room.projectIds.includes(p.id);
                      return (
                        <CommandItem
                          key={p.id}
                          value={`${p.name} ${p.root}`}
                          onSelect={() => toggleProject(p.id)}
                          className="cursor-pointer"
                        >
                          <Folder className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[12.5px]">{p.name}</div>
                            <div className="truncate text-[10.5px] text-muted-foreground font-mono">
                              {p.root}
                            </div>
                          </div>
                          {active && <Check className="w-3.5 h-3.5 text-moss-text shrink-0" />}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {selectedProjects.length > 1 &&
        selectedProjects.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={disabled}
            title={`Remover ${p.name}`}
            onClick={() => setProjectIds(room.projectIds.filter((id) => id !== p.id))}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-border bg-paper-sunk text-[11px] text-foreground hover:bg-paper-hover cursor-pointer"
          >
            <span className="truncate max-w-[110px]">{p.name}</span>
            <X className="w-3 h-3 opacity-60" />
          </button>
        ))}

      {selectedProjects.length === 1 && (
        <button
          type="button"
          disabled={disabled}
          aria-label={`Remover projeto ${selectedProjects[0]!.name}`}
          title="Voltar para Todo o Bordo"
          onClick={() => setProjectIds([])}
          className="inline-flex items-center justify-center h-6 w-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-paper-hover cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      <div className="ml-auto flex items-center">
        {local ? (
          <Select
            disabled={disabled}
            value={room.access ?? 'inspect'}
            onValueChange={(v) => onPatch({ access: v as Access })}
          >
            <SelectTrigger
              size="sm"
              aria-label="Ferramentas e permissões"
              className={cn(
                'h-7 px-2 text-[11.5px] border-border bg-paper text-foreground',
                room.access === 'work' && 'border-danger/40 bg-danger-wash/60 text-danger',
              )}
            >
              {room.access === 'work' && <ShieldAlert className="w-3 h-3 text-danger" />}
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" position="popper">
              <SelectItem value="context">Somente contexto</SelectItem>
              <SelectItem value="inspect">Investigar (leitura)</SelectItem>
              <SelectItem value="work">Executar · editar arquivos</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <span className="text-[11px] text-muted-foreground">Somente contexto</span>
        )}
      </div>
    </div>
  );
}
