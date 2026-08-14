import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * File picker styled to match the rest of the form controls.
 *
 * The native file button is sized to the full control height (no extra
 * vertical padding) - padding on both the input and the button clips the label.
 */
const FileInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      type="file"
      ref={ref}
      className={cn(
        "flex h-10 w-full cursor-pointer rounded-md border border-input bg-background pr-3 text-sm text-foreground ring-offset-background",
        "file:mr-3 file:h-10 file:cursor-pointer file:rounded-l-md file:border-0 file:bg-primary file:px-4 file:py-0 file:text-sm file:font-semibold file:text-primary-foreground hover:file:bg-primary/90",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
);
FileInput.displayName = "FileInput";

export { FileInput };
