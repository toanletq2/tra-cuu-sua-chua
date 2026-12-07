import React from 'react';
import { AnimatePresence, motion } from 'motion/react';

export const IOS_EASE = [0.22, 1, 0.36, 1] as const;

const slideVariants = {
  enter: (direction: number) => ({
    x: direction >= 0 ? '26%' : '-26%',
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
    transition: {
      duration: 0.36,
      ease: IOS_EASE,
    },
  },
  exit: (direction: number) => ({
    x: direction >= 0 ? '-18%' : '18%',
    opacity: 0,
    transition: {
      duration: 0.28,
      ease: IOS_EASE,
    },
  }),
};

interface SlideTransitionProps {
  /** Unique key representing the active view; changing this triggers the directional slide. */
  viewKey: string;
  /** Positive (+1) slides right-to-left (forward / deeper); negative (-1) slides left-to-right (back). */
  direction?: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * iOS-style directional horizontal slide + fade transition using GPU transform & opacity.
 * Uses `popLayout` + `overflow-x-clip` so the old and new views overlap seamlessly with zero blank flash
 * and without breaking `position: sticky` headers inside children.
 */
export const SlideTransition: React.FC<SlideTransitionProps> = ({
  viewKey,
  direction = 1,
  className = '',
  children,
}) => {
  return (
    <div className={`relative w-full overflow-x-clip ${className}`}>
      <AnimatePresence mode="popLayout" initial={false} custom={direction}>
        <motion.div
          key={viewKey}
          custom={direction}
          variants={slideVariants}
          initial="enter"
          animate="center"
          exit="exit"
          className="w-full will-change-transform"
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

interface ExpandCollapseProps {
  open: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * Smooth vertical expand/collapse transition for accordions, search bars, and inline panels.
 */
export const ExpandCollapse: React.FC<ExpandCollapseProps> = ({
  open,
  className = '',
  children,
}) => {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{
            height: 'auto',
            opacity: 1,
            transition: { duration: 0.3, ease: IOS_EASE },
          }}
          exit={{
            height: 0,
            opacity: 0,
            transition: { duration: 0.24, ease: IOS_EASE },
          }}
          className={`overflow-hidden ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
