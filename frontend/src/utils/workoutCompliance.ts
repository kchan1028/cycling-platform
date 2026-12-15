// How closely a workout was followed, as the server judges it (the same for rider and coach).
export type ComplianceState = 'on_plan' | 'partly' | 'off_plan' | 'missed' | 'done';
export interface WorkoutCompliance {state: ComplianceState; reason: string}

export const COMPLIANCE_LABEL: Record<ComplianceState, string> = {
 on_plan: 'On plan', partly: 'Partly to plan', off_plan: 'Off plan', missed: 'Missed', done: 'Done',
};

// "On plan: 62 of 60 planned minutes (103%)…", read out with the colour so the colour never stands alone.
export const complianceText = (compliance: WorkoutCompliance) => `${COMPLIANCE_LABEL[compliance.state]}: ${compliance.reason}`;
