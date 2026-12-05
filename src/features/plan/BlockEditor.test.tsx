import { fireEvent, render, screen } from '@testing-library/react-native';

import type { PlanEditIssue } from '@/data/plan/inputs';
import { BlockEditor, issueField, type BlockDraft } from '@/features/plan/BlockEditor';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';

const text = strings.plan;

const INITIAL: BlockDraft = {
  name: 'Bloque 1',
  weeks: 4,
  deloadWeek: 3,
  rirByWeek: ['3', '2', '1–2', 'control'],
};

function renderEditor(props: Partial<React.ComponentProps<typeof BlockEditor>> = {}) {
  const onSave = jest.fn();
  const onCancel = jest.fn();
  const result = render(
    <BlockEditor
      initial={INITIAL}
      busy={false}
      issues={[]}
      onSave={onSave}
      onCancel={onCancel}
      {...props}
    />,
  );
  return { result, onSave, onCancel };
}

const rirField = (n: number) => screen.getByLabelText(fill(text.rirLabel, { n }));

async function chooseWeeks(n: number) {
  await fireEvent.press(
    screen.getByRole('radio', { name: n === 1 ? text.weeksOne : fill(text.weeksMany, { n }) }),
  );
}

it('shows the block as it is', async () => {
  await renderEditor().result;
  expect(screen.getByLabelText(text.blockNameLabel).props.value).toBe('Bloque 1');
  expect(screen.getByRole('radio', { name: '4 semanas', checked: true })).toBeTruthy();
  expect(
    screen.getByRole('radio', { name: fill(text.deloadOption, { n: 4 }), checked: true }),
  ).toBeTruthy();
  expect([1, 2, 3, 4].map((n) => rirField(n).props.value)).toEqual(['3', '2', '1–2', 'control']);
});

it('adds weeks with RIR "2" and keeps what was written', async () => {
  await renderEditor().result;
  await chooseWeeks(6);
  expect([1, 2, 3, 4, 5, 6].map((n) => rirField(n).props.value)).toEqual([
    '3',
    '2',
    '1–2',
    'control',
    '2',
    '2',
  ]);
  expect(screen.getByRole('radio', { name: fill(text.deloadOption, { n: 6 }) })).toBeTruthy();
});

it('clears the deload week when it falls outside the block', async () => {
  await renderEditor().result;
  await chooseWeeks(3);
  expect(screen.getByRole('radio', { name: text.noDeloadOption, checked: true })).toBeTruthy();
  expect(screen.queryByLabelText(fill(text.rirLabel, { n: 4 }))).toBeNull();
});

it('hands the deload week over counted from 0', async () => {
  const { result, onSave } = renderEditor();
  await result;
  await fireEvent.press(screen.getByRole('radio', { name: fill(text.deloadOption, { n: 2 }) }));
  await fireEvent.press(screen.getByRole('button', { name: text.save }));
  expect(onSave).toHaveBeenCalledWith({ ...INITIAL, deloadWeek: 1 });
});

it('shows each issue next to its field', async () => {
  await renderEditor({
    issues: [
      { path: ['rirByWeek', 1], code: 'too_small' },
      { path: ['name'], code: 'too_small' },
    ],
  }).result;
  expect(screen.getByText(fill(text.errors.rirEmpty, { n: 2 }))).toBeTruthy();
  expect(screen.getByText(text.errors.nameEmpty)).toBeTruthy();
  expect(screen.queryByText(fill(text.errors.rirEmpty, { n: 1 }))).toBeNull();
});

const ISSUES: PlanEditIssue[] = [
  { path: ['rirByWeek', 1], code: 'too_small' },
  { path: ['name'], code: 'too_small' },
];

it('hides the issue of a field once it is edited, and keeps the others', async () => {
  await renderEditor({ issues: ISSUES }).result;
  await fireEvent.changeText(rirField(2), '1');
  expect(screen.queryByText(fill(text.errors.rirEmpty, { n: 2 }))).toBeNull();
  expect(screen.getByText(text.errors.nameEmpty)).toBeTruthy();
});

it('shows the issues of a new attempt again', async () => {
  const element = (issues: PlanEditIssue[]) => (
    <BlockEditor
      initial={INITIAL}
      busy={false}
      issues={issues}
      onSave={jest.fn()}
      onCancel={jest.fn()}
    />
  );
  await render(element(ISSUES));
  await fireEvent.changeText(rirField(2), '1');
  expect(screen.queryByText(fill(text.errors.rirEmpty, { n: 2 }))).toBeNull();
  await screen.rerender(element([...ISSUES]));
  expect(screen.getByText(fill(text.errors.rirEmpty, { n: 2 }))).toBeTruthy();
});

it('knows which issues have a field in the editor', () => {
  expect(issueField({ path: ['weeks'], code: 'too_big' })).toBeNull();
  expect(issueField({ path: ['rirByWeek'], code: 'too_small' })).toBeNull();
  expect(issueField({ path: ['rirByWeek', 2], code: 'too_small' })).toBe('rirByWeek.2');
  expect(issueField({ path: ['name'], code: 'too_small' })).toBe('name');
});

it('cancels without saving', async () => {
  const { result, onSave, onCancel } = renderEditor();
  await result;
  await fireEvent.press(screen.getByRole('button', { name: text.cancel }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onSave).not.toHaveBeenCalled();
});
