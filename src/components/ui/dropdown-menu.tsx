import * as React from "react"
import { Menu as BaseMenu } from "@base-ui/react/menu"

import { cn } from "../../lib/utils"

const DropdownMenu = BaseMenu.Root
const DropdownMenuTrigger = BaseMenu.Trigger

const DropdownMenuContent = ({ className, sideOffset = 4, align = "end", ...props }:
  React.ComponentPropsWithoutRef<typeof BaseMenu.Popup> & { sideOffset?: number; align?: "start" | "center" | "end" }) => (
  <BaseMenu.Portal>
    <BaseMenu.Positioner sideOffset={sideOffset} align={align} className="z-50">
      <BaseMenu.Popup
        className={cn("min-w-[12rem] rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-none", className)}
        {...props}
      />
    </BaseMenu.Positioner>
  </BaseMenu.Portal>
)

const DropdownMenuItem = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof BaseMenu.Item>) => (
  <BaseMenu.Item
    className={cn(
      "flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      className
    )}
    {...props}
  />
)

const DropdownMenuLabel = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("label px-2 py-1.5", className)} {...props} />
)

const DropdownMenuSeparator = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof BaseMenu.Separator>) => (
  <BaseMenu.Separator className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />
)

export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator }
