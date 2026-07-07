# Dynamic Config Data Flow

## Pitfall: Emptying a Hardcoded List Breaks Dependent Components

When converting hardcoded lists (e.g., `DCP_PHASES = ['DCP1','DCP2','DCP3','DCP4']`) to dynamic data loaded from plugin config:

### The Wrong Way

```tsx
// ❌ Step 1: Replace hardcoded array with empty array
const DCP_PHASES: any[] = [] // "will be loaded dynamically later"

// Step 2: Update the phase list component...
function PhaseTemplates({ phases, ... }) {
  // uses phases prop ✓
  function add() { onChange([...phases, ...]) } ✓
}

// ❌ BUT: PhaseSelector, ChecklistConfigPanel, MaterialTemplates
// still reference DCP_PHASES (now empty!) — silently broken
```

### Symptoms

- Phase selection dropdowns show no options
- Multi-select checkboxes render nothing
- Phase tab buttons disappear
- No console errors — the array is just empty

### The Right Way

**Step 1**: Identify ALL components that reference the old const

```bash
rg "DCP_PHASES\|DCP_NODES" web/src/
```

**Step 2**: Remove the const entirely, derive data from the loaded state

```tsx
// Derive phase code list from loaded phases
const phaseCodes = phases.map(p => p.phase_code)

// Pass to ALL components that need it
<MaterialTemplates phaseCodes={phaseCodes} ... />
<IndicatorTemplates phaseCodes={phaseCodes} ... />
<PhaseSelector phases={phaseCodes} ... />
<ChecklistConfigPanel phases={phases} ... />
```

**Step 3**: Update every component's props interface

```tsx
// PhaseSelector — needs string[] for checkboxes
const PhaseSelector: React.FC<{
  phases: string[]  // ← was referencing DCP_NODES directly
  ...
}>

// ChecklistConfigPanel — needs full objects for phase tabs
const ChecklistConfigPanel: React.FC<{
  phases: any[]  // ← was referencing DCP_NODES directly
  ...
}> = ({ phases, ... }) => {
  const phaseCodes = phases.map(p => p.phase_code)
  // use phaseCodes instead of DCP_NODES
}
```

## Checklist for Any Hardcoded-to-Dynamic Migration

1. `rg "OLD_CONST"` — find all references
2. Add prop to every component that needs the data — don't share via module-level mutable var
3. Update ALL `<PhaseSelector>` / `<ChecklistConfigPanel>` / etc. invocations
4. Test config page in every tab (not just the one you changed)
5. Test the dependent consumer page (e.g., review creation form dropdown)
