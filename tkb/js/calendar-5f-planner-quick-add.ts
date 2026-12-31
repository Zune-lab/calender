// Ô tên của việc MỚI: tự điền ngày/giờ từ câu gõ vào.
import { parseQuickAdd } from '../../core/quick-add';
import { fmtLocalDate } from '../../core/shared';
import { tkbState } from './calendar-0-state';
import { plannerFmtHM } from './calendar-4-planner-notify';
import { plannerParseHM } from './calendar-5a2-planner-editor';

const field = (name: string) => document.getElementById(`planner-editor-${name}`) as HTMLInputElement | null;

// Trả về true nếu có điền thêm được gì
function apply() {
    const draft = tkbState.plannerEditingDraft;
    const title = field('title'), date = field('date'), start = field('start'), end = field('end');
    if (!draft || draft.id || !title || !date || !start || !end) return false;
    const q = parseQuickAdd(title.value);
    if (!q.title || (!q.date && q.start === undefined && !q.duration)) return false;

    const oldStart = plannerParseHM(start.value) ?? draft.start_min;
    const length = q.duration ?? ((plannerParseHM(end.value) ?? oldStart + 60) - oldStart);
    const from = q.start ?? oldStart;
    title.value = q.title;
    if (q.date) { date.value = fmtLocalDate(q.date); date.dispatchEvent(new Event('change', { bubbles: true })); }
    start.value = plannerFmtHM(from);
    end.value = plannerFmtHM(Math.min(1440, q.end ?? from + length));
    return true;
}

field('title')?.addEventListener('change', apply);
// Enter lần đầu chỉ điền để xem lại, Enter lần nữa mới lưu (chặn trước trình nghe lưu của ô)
document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target === field('title') && apply()) {
        e.preventDefault();
        e.stopPropagation();
    }
}, true);
