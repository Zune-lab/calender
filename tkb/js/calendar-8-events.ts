// @ts-check
// ===== calendar-8-events.ts ===== gắn sự kiện cho calendar.html (thay onclick="..." trong HTML).
// HTML khai báo data-on-<sự kiện>="tên hành động", tham số ở data-arg / data-arg2.
import { openPlannerStats } from './calendar-5c-planner-stats';
import { openPlannerUnfinished } from './calendar-5e-planner-unfinished';
import { byId } from '../../core/shared';
import { plannerFitEditor } from './calendar-5a2-planner-editor';

type Action = (el: HTMLElement, e: Event) => unknown;
const w = window as any;
const arg = (el: HTMLElement) => el.dataset.arg as string;

/** Gọi window[name] với đúng tham số mà onclick cũ truyền vào (tra lúc sự kiện xảy ra). */
const call = (name: string, args: (el: HTMLElement, e: Event) => unknown[] = () => []): Action =>
    (el, e) => w[name](...args(el, e));
const plain = (...names: string[]) => Object.fromEntries(names.map((n) => [n, call(n)]));
const withArg = (...names: string[]) => Object.fromEntries(names.map((n) => [n, call(n, (el) => [arg(el)])]));
const withNumber = (...names: string[]) => Object.fromEntries(names.map((n) => [n, call(n, (el) => [Number(arg(el))])]));
const withEvent = (...names: string[]) => Object.fromEntries(names.map((n) => [n, call(n, (_, e) => [e])]));
const withButton = (...names: string[]) => Object.fromEntries(names.map((n) => [n, call(n, (el) => [el, arg(el)])]));

const actions: Record<string, Action> = {
    openPlannerStats: () => { openPlannerStats(); },
    openPlannerUnfinished: () => { openPlannerUnfinished(); },
    ...plain('logout', 'captureFullTimetable', 'openProfile', 'openAppearance', 'openPlannerQuickAdd', 'goToPlannerNow',
        'goToPlannerThisWeek', 'sendTestPush', 'applyCustomBG', 'resetCustomBG', 'applySubjectColor',
        'resetSubjectColors', 'applyCustomAccentColor', 'randomizeAccentColor', 'resetAccentColor',
        'resetPersonalization', '_cancelCapturePreview'),
    ...withArg('switchAuthTab', 'navigateWithFade', 'setPlannerViewMode', 'addDetail', 'openModalById',
        'restoreDetail', 'hardDeleteDetail', 'deleteDetail', 'markTaskDone', 'unmarkTask'),
    ...withNumber('changeWeek', 'changePlannerWeek'),
    ...withEvent('handleAuth', 'toggleProfileDropdown', 'toggleWeekDropdown', 'toggleNotifLeadDropdown'),
    ...withButton('clearAllActiveItems', 'emptyTrashBin', 'restoreAllTrashItems'),
    switchTab: call('switchTab', (el) => [arg(el), el, el.dataset.arg2]),
    applyPresetColor: call('applyPresetColor', (el) => [arg(el), el]),
    applyPresetAccentColor: call('applyPresetAccentColor', (el) => [arg(el), el]),
    toggleTrash: call('toggleTrash', (el) => [arg(el), el.dataset.arg2]),
    handleEnter: call('handleEnter', (el, e) => [e, arg(el)]),
    savePlannerNotifLead: call('savePlannerNotifLead', (el) => [(el as HTMLInputElement).value]),
    togglePassword: (el) => {
        const input = byId('auth-password') as HTMLInputElement;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        el.textContent = show ? 'Hide' : 'Show';
    },
    plannerFitEditor: () => plannerFitEditor(),
    focusInput: (el) => el.querySelector('input')?.focus(),
};

const EVENTS = ['click', 'change', 'keypress', 'submit', 'toggle', 'mouseenter'];
const run = (el: HTMLElement, type: string, e: Event) => actions[el.getAttribute(`data-on-${type}`)!]?.(el, e);

for (const type of EVENTS) {
    const attr = `data-on-${type}`;
    // Phần tử có sẵn trong HTML: gắn thẳng lên nó, để stopPropagation() trong các dropdown vẫn chặn được như cũ.
    const bound = new WeakSet<Element>();
    for (const el of document.querySelectorAll<HTMLElement>(`[${attr}]`)) {
        bound.add(el);
        el.addEventListener(type, (e) => run(el, type, e));
    }
    // Phần tử vẽ sau (thẻ môn, ghi chú, nút màu): uỷ quyền trên document.
    document.addEventListener(type, (e) => {
        const el = (e.target as Element).closest?.<HTMLElement>(`[${attr}]`);
        if (el && !bound.has(el)) run(el, type, e);
    }, true);
}
