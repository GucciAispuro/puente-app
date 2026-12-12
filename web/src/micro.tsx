// The AI Micro's six keys, as a section of a menu: pick which key opens this project.
import { t } from './i18n';
import { cmd, useStore } from './store';
import type { MenuItem } from './ui';

export function useMicroItems(projectId: string): MenuItem[] {
  const micro = useStore((s) => s.micro);
  const projects = useStore((s) => s.projects);
  const slots = micro?.enabled ? micro.slots : [];
  const mine = slots.indexOf(projectId);
  return [
    { heading: t('AI Micro key') },
    ...Array.from({ length: 6 }, (_, i): MenuItem => {
      const holder = slots[i] ?? null;
      const name = holder && holder !== projectId ? projects.find((p) => p.id === holder)?.name : null;
      return {
        label: t('Key {n}', { n: i + 1 }),
        hint: holder === projectId ? t('This project') : name ? t('Now: {name}', { name }) : t('Free'),
        selected: mine === i,
        onSelect: () => cmd('microAssign', { projectId, slot: i }),
      };
    }),
    ...(mine >= 0 ? [{ label: t('Remove from its key'), onSelect: () => cmd('microAssign', { projectId, slot: null }) } as MenuItem] : []),
  ];
}
