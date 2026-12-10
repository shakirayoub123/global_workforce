import type { TaskStatus } from '@workforce/validators';

/**
 * Pure progress roll-up (plan §6.2: subtasks → tasks → project). No database here, so
 * the rules are tested on their own.
 *
 * - A done task is 100, whatever its subtasks say.
 * - A task with live subtasks is the rounded average of its subtasks, to any depth.
 * - Any other task is the progress last set on it.
 * - A project is the average of its top-level tasks; null when it has none.
 */

export type TaskNode = {
  id: string;
  projectId: string;
  parentId: string | null;
  status: TaskStatus;
  progress: number;
};

export type Rolled = { progress: number; subtaskCount: number; subtasksDone: number };

const average = (values: number[]) =>
  Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);

/** Every task's rolled-up progress and subtask counts. `nodes` are the live tasks. */
export function rollUp(nodes: TaskNode[]): Map<string, Rolled> {
  const children = new Map<string, TaskNode[]>();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }

  const out = new Map<string, Rolled>();
  const visiting = new Set<string>();
  const visit = (n: TaskNode): number => {
    const known = out.get(n.id);
    if (known) return known.progress;
    if (visiting.has(n.id)) return n.progress; // a cycle can't be made, but never loop
    visiting.add(n.id);
    const kids = children.get(n.id) ?? [];
    const kidProgress = kids.map(visit);
    const progress = n.status === 'done' ? 100 : kids.length ? average(kidProgress) : n.progress;
    out.set(n.id, {
      progress,
      subtaskCount: kids.length,
      subtasksDone: kids.filter((k) => k.status === 'done').length,
    });
    visiting.delete(n.id);
    return progress;
  };
  for (const n of nodes) visit(n);
  return out;
}

export type ProjectRolled = { progress: number | null; taskCount: number; tasksDone: number };

/** Each project's progress from its top-level tasks. */
export function projectRollUp(nodes: TaskNode[]): Map<string, ProjectRolled> {
  const rolled = rollUp(nodes);
  const byProject = new Map<string, TaskNode[]>();
  for (const n of nodes) {
    if (n.parentId) continue;
    const list = byProject.get(n.projectId) ?? [];
    list.push(n);
    byProject.set(n.projectId, list);
  }
  const out = new Map<string, ProjectRolled>();
  for (const [projectId, top] of byProject) {
    out.set(projectId, {
      progress: average(top.map((t) => rolled.get(t.id)!.progress)),
      taskCount: top.length,
      tasksDone: top.filter((t) => t.status === 'done').length,
    });
  }
  return out;
}

/** What a project with no tasks reports. */
export const NO_TASKS: ProjectRolled = { progress: null, taskCount: 0, tasksDone: 0 };
