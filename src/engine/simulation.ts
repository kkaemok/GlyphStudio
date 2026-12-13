import type { BarElement, Element } from '../model/project'

export type Simulation = {
  health: number; maxHealth: number; stamina: number; maxStamina: number;
  mana: number; experience: number; custom: number; customName: string;
}
export const defaultSimulation: Simulation = {
  health: 80, maxHealth: 100, stamina: 65, maxStamina: 100,
  mana: 50, experience: 35, custom: 50, customName: 'custom',
}

export function simulatedValue(expression: string, simulation: Simulation): number | undefined {
  const normalized = expression.trim().replace(/^\(number\)/, '')
  const values: Record<string, number> = {
    health: simulation.health, max_health: simulation.maxHealth,
    'papi:tunacan_stamina': simulation.stamina, 'papi:tunacan_stamina_max': simulation.maxStamina,
    'papi:tunacan_stamina_ratio': simulation.stamina / Math.max(1, simulation.maxStamina),
    mana: simulation.mana, experience: simulation.experience,
  }
  if (normalized && Number.isFinite(Number(normalized))) return Number(normalized)
  if (normalized === simulation.customName) return simulation.custom
  return Object.hasOwn(values, normalized) ? values[normalized] : undefined
}

export function simulatePattern(pattern: string, simulation: Simulation) {
  return pattern.replace(/\[([^\]]+)\]/g, (match: string, expression: string) =>
    String(simulatedValue(expression, simulation) ?? match))
}

export function barValues(bar: BarElement, simulation: Simulation): [value: number, maximum: number] {
  if (bar.binding === 'health') return [simulation.health, simulation.maxHealth]
  if (bar.binding === 'stamina') return [simulation.stamina, simulation.maxStamina]
  return [simulatedValue(bar.value, simulation) ?? simulation.custom, simulatedValue(bar.max, simulation) ?? 100]
}

export function matchesCondition(condition: Element['condition'], simulation: Simulation) {
  if (!condition) return true
  const first = simulatedValue(condition.first, simulation)
  const second = simulatedValue(condition.second, simulation)
  if (first === undefined || second === undefined) return true
  switch (condition.operation) {
    case '==': return first === second
    case '!=': return first !== second
    case '>=': return first >= second
    case '<=': return first <= second
    case '<': return first < second
    case '>': return first > second
  }
}

export const labelSize = (height: number) => Math.max(2, Math.min(7, height - 2))
