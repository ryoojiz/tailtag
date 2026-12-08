import type { ReactNode } from 'react'
import { Brand } from './brand'
import { UserMenu } from './user-menu'

export function AppHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center gap-4 px-4 sm:px-6">
        <Brand />
        <div className="flex flex-1 items-center justify-end gap-3">
          {children}
          <UserMenu />
        </div>
      </div>
    </header>
  )
}
