import { cn } from "@/lib/utils";
import { motion } from "framer-motion";

export const GridPattern = ({ offsetX, offsetY, className }: { offsetX: any, offsetY: any, className?: string }) => {
  return (
    <svg className={cn("w-full h-full", className)}>
      <defs>
        <motion.pattern
          id="grid-pattern"
          width="40"
          height="40"
          patternUnits="userSpaceOnUse"
          x={offsetX}
          y={offsetY}
        >
          <path
            d="M 40 0 L 0 0 0 40"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
        </motion.pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid-pattern)" />
    </svg>
  );
};
