'use client'

import { Player } from '@/components/layout/player'
import { Sidebar } from '@/components/layout/sidebar'
import { ScrollArea } from '@/components/ui/scroll-area'

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <main className="relative flex h-dvh w-full bg-amber-500 font-sans ">
      <Sidebar />
      <ScrollArea blur className="h-full w-full">
        {children}
      </ScrollArea>
      <Player />
    </main>
  )
}
