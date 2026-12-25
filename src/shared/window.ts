export type WindowRole = 'primary' | 'secondary'

export const WINDOW_ROLE_ARG = '--hypora-window-role='

export function parseWindowRole(argv: string[]): WindowRole {
  const arg = argv.find((value) => value.startsWith(WINDOW_ROLE_ARG))
  if (!arg) return 'primary'
  const role = arg.slice(WINDOW_ROLE_ARG.length)
  return role === 'primary' || role === 'secondary' ? role : 'primary'
}

export function windowRoleArg(role: WindowRole): string {
  return `${WINDOW_ROLE_ARG}${role}`
}
