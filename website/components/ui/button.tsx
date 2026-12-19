// Adapted from shadcn/ui Button (MIT).
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-[7px] text-sm font-[540] whitespace-nowrap motion-safe:transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default: "bg-[#1b212c] text-white hover:bg-[#343c49]",
        outline:
          "border border-(--line) bg-(--paper) text-(--ink) hover:bg-(--wash)",
        media:
          "rounded-full border border-white/30 bg-[#0d171e]/90 text-white hover:bg-[#0a1016] focus-visible:-outline-offset-4 focus-visible:outline-white",
      },
      size: {
        default: "min-h-10 px-4",
        lg: "min-h-12 px-[1.3rem] text-[0.94rem]",
        sm: "h-8 px-3.5 text-[0.8125rem]",
        icon: "size-8",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
)

function Button({
  variant,
  size,
  className,
  asChild = false,
  ...props
}: ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot : "button"
  return (
    <Component
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Button }
