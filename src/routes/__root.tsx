import {
  createRootRouteWithContext,
  HeadContent,
  Scripts,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { Toaster } from 'sonner'
import { UploadsProvider } from '#/components/uploads/upload-manager'
import { TooltipProvider } from '#/components/ui/tooltip'
import type { RouterContext } from '#/router'
import appCss from '../styles.css?url'

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Tailtag — Event photo review & delivery',
      },
      {
        name: 'description',
        content:
          'A fast, keyboard-first DAM for culling, annotating, and delivering event photography.',
      },
      { name: 'theme-color', content: '#09090b' },
      
      { name: 'link', rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen bg-background text-foreground">
        <TooltipProvider delayDuration={250}>
          <UploadsProvider>{children}</UploadsProvider>
        </TooltipProvider>
        <Toaster theme="dark" position="bottom-right" richColors closeButton />
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
