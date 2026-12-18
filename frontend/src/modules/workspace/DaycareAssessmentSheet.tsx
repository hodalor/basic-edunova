import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import { eduovaApi } from '../../api/eduovaApi';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';

type ScoreRow = {
  domain: string;
  item: string;
  rating: string;
  comment: string;
};

const DOMAINS: Array<{ domain: string; items: string[] }> = [
  {
    domain: 'Cognitive Development',
    items: [
      'Child plays a game that involves comparing',
      'Child plays a game that involves generating solutions',
      'Child compares quantities',
      'Child narrates own experiences',
      'Child can copy basic shapes',
      'Child can copy own name',
    ],
  },
  {
    domain: 'Approaches to Learning',
    items: [
      'Child joins in play with other children',
      'Child engages in role play',
      'Child shows curiosity about events taking place around him/her',
      'Child participates in a variety of learning activities',
      'Child explores things around him/her',
    ],
  },
  {
    domain: 'Physical Development — Fine Motor',
    items: [
      'Child builds a tower of up to 5 blocks',
      'Child traces basic shapes',
      'Child shreds paper',
      'Child moulds different shapes using clay, plasticine or play dough',
      'Child turns pages of the book',
    ],
  },
  {
    domain: 'Physical Development — Gross Motor',
    items: [
      'Child runs around objects',
      'Child balances on one foot for five seconds',
      'Child pushes an object',
      'Child jumps from a height of knee high',
      'Child throws and catches the ball',
    ],
  },
  {
    domain: 'Language — Receptive',
    items: [
      'Child follows 2-part instructions',
      'Child follows 3-part instructions',
      'Child understands position concepts',
      'Child uses non-verbal gestures to show understanding of activities or instructions',
    ],
  },
  {
    domain: 'Language — Expressive',
    items: [
      'Child uses a minimum of 3 to 4 words in a sentence',
      'Child greets others',
      'Child names members of the immediate family',
      'Child responds verbally to questions',
    ],
  },
  {
    domain: 'Reading',
    items: [
      'Child shows interest in pictures',
      'Child holds a book appropriately',
      'Child pretends to read a book',
      'Child recognizes printed symbols',
    ],
  },
  {
    domain: 'Social Emotional — Interpersonal Skills',
    items: [
      'Child creates opportunities to play with siblings/peers',
      'Child provides help to peers when needed',
      'Child asks for help and provides help to peers when needed',
      'Child plays with peers',
      'Child shares with others',
    ],
  },
  {
    domain: 'Social Emotional — Self-awareness',
    items: [
      'Child shows preference for toys or objects',
      'Child says own name',
      'Child identifies own belongings',
      'Child describes immediate family members',
      'Child describes the relationship of family members',
      'Child demonstrates satisfaction at a completed task',
    ],
  },
  {
    domain: 'Social Emotional — Self-competence',
    items: ['Child changes behaviour to attract attention of others', 'Child shows emotions'],
  },
  {
    domain: 'Social Emotional — Self-expression',
    items: [
      'Child uses role play to respond to emotions',
      'Child engages in activities independently',
      'Child names one or two attributes about self',
    ],
  },
  {
    domain: 'Social Emotional — Self-concept',
    items: ['Child describes relationships with others'],
  },
  {
    domain: 'Spiritual and Moral — Knowledge of God',
    items: [
      'Child says a short prayer',
      'Child sings a religious song',
      'Child retells a religious story',
      'Child shows gratitude by saying thank you',
    ],
  },
  {
    domain: 'Spiritual and Moral — Respect for Human Values',
    items: [
      'Child shows friendships in own environment',
      'Child builds friendships',
      'Child cares for the environment',
      'Child identifies own nationality',
    ],
  },
  {
    domain: 'Spiritual and Moral — Respect for National Values',
    items: ['Child identifies the national flag', 'Child obeys rules'],
  },
];

const RATING_LABELS: Record<string, string> = {
  '0': '0 — Not Established',
  '1': '1 — Emerging',
  '2': '2 — Moderate',
  '3': '3 — Established',
};

const itemKey = (domain: string, item: string) => `${domain}::${item}`;

const emptyScores = () => {
  const next: Record<string, ScoreRow> = {};
  DOMAINS.forEach((group) => {
    group.items.forEach((item) => {
      next[itemKey(group.domain, item)] = {
        domain: group.domain,
        item,
        rating: '',
        comment: '',
      };
    });
  });
  return next;
};

type SavedAssessment = {
  id: string;
  child_name: string;
  gender?: string | null;
  age_band?: string | null;
  assessor_name?: string | null;
  period_start?: string | null;
  period_end?: string | null;
  class_name?: string | null;
  created_at?: string;
  scores?: ScoreRow[];
};

const DaycareAssessmentSheet = () => {
  const queryClient = useQueryClient();
  const [header, setHeader] = useState({
    child_name: '',
    gender: 'Female',
    age_band: '3-4',
    assessor_name: '',
    period_start: '',
    period_end: '',
    class_name: '',
    intake_name: '',
  });
  const [scores, setScores] = useState<Record<string, ScoreRow>>(emptyScores);
  const assessmentsQuery = useQuery({
    queryKey: ['daycare-assessments'],
    queryFn: () => eduovaApi.daycare.assessments(),
  });
  const saved = (assessmentsQuery.data || []) as SavedAssessment[];

  const updateScore = (key: string, patch: Partial<ScoreRow>) => {
    setScores((current) => ({
      ...current,
      [key]: { ...current[key], ...patch },
    }));
  };

  const saveAssessment = useMutation({
    mutationFn: () =>
      eduovaApi.daycare.saveAssessment({
        ...header,
        scores: Object.values(scores).filter((row) => row.rating !== '' || row.comment.trim()),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['daycare-assessments'] });
      toast.success('Daycare result sheet saved.');
      setHeader({
        child_name: '',
        gender: 'Female',
        age_band: '3-4',
        assessor_name: '',
        period_start: '',
        period_end: '',
        class_name: '',
        intake_name: '',
      });
      setScores(emptyScores());
    },
    onError: () => {
      toast.error('Unable to save the daycare result sheet.');
    },
  });

  const ratedCount = useMemo(
    () => Object.values(scores).filter((row) => row.rating !== '').length,
    [scores]
  );

  return (
    <div className="space-y-6">
      <Card
        title="ECAT scoring sheet"
        description="Age 3–4 years. Rate each item from 0 to 3 and add the teacher comment."
      >
        <form
          className="space-y-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (!header.child_name.trim()) {
              toast.error('Enter the child name.');
              return;
            }
            saveAssessment.mutate();
          }}
        >
          <div className="grid gap-3 md:grid-cols-4">
            <Input
              label="Child name"
              value={header.child_name}
              onChange={(event) => setHeader((current) => ({ ...current, child_name: event.target.value }))}
            />
            <Select
              label="Gender"
              value={header.gender}
              onChange={(event) => setHeader((current) => ({ ...current, gender: event.target.value }))}
            >
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </Select>
            <Select
              label="Age band"
              value={header.age_band}
              onChange={(event) => setHeader((current) => ({ ...current, age_band: event.target.value }))}
            >
              <option value="3-4">3–4 years</option>
              <option value="4-5">4–5 years</option>
              <option value="5-6">5–6 years</option>
            </Select>
            <Input
              label="Teacher / assessor"
              value={header.assessor_name}
              onChange={(event) => setHeader((current) => ({ ...current, assessor_name: event.target.value }))}
            />
            <Input
              label="Class"
              value={header.class_name}
              onChange={(event) => setHeader((current) => ({ ...current, class_name: event.target.value }))}
            />
            <Input
              label="Admission intake"
              value={header.intake_name}
              onChange={(event) => setHeader((current) => ({ ...current, intake_name: event.target.value }))}
            />
            <Input
              label="Period from"
              type="date"
              value={header.period_start}
              onChange={(event) => setHeader((current) => ({ ...current, period_start: event.target.value }))}
            />
            <Input
              label="Period to"
              type="date"
              value={header.period_end}
              onChange={(event) => setHeader((current) => ({ ...current, period_end: event.target.value }))}
            />
          </div>

          <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
            <p className="font-semibold text-slate-800">Score key</p>
            <p>0 — Child does not perform the task. Not Established (0–39).</p>
            <p>1 — Child begins the task. Emerging (40–54).</p>
            <p>2 — Child partly performs the task. Moderate (55–69).</p>
            <p>3 — Child successfully performs the task. Established (70–100).</p>
          </div>

          {DOMAINS.map((group) => (
            <div key={group.domain} className="space-y-3">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700">{group.domain}</h3>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="py-2 pr-3 font-medium">Item</th>
                      <th className="py-2 pr-3 font-medium">Rating</th>
                      <th className="py-2 font-medium">Comment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map((item) => {
                      const key = itemKey(group.domain, item);
                      const row = scores[key];
                      return (
                        <tr key={key} className="border-t border-slate-100 align-top">
                          <td className="py-2 pr-3 text-slate-800">{item}</td>
                          <td className="py-2 pr-3">
                            <select
                              className="w-44 rounded-xl border border-slate-200 px-3 py-2"
                              value={row.rating}
                              onChange={(event) => updateScore(key, { rating: event.target.value })}
                            >
                              <option value="">Select</option>
                              {Object.entries(RATING_LABELS).map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2">
                            <input
                              className="w-full rounded-xl border border-slate-200 px-3 py-2"
                              value={row.comment}
                              placeholder="Established, Emerging, Moderate, Not Established"
                              onChange={(event) => updateScore(key, { comment: event.target.value })}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-slate-500">{ratedCount} items rated</p>
            <Button type="submit" loading={saveAssessment.isPending}>
              Save result sheet
            </Button>
          </div>
        </form>
      </Card>

      <Card title="Saved sheets" description="Results recorded for this school.">
        {saved.length ? (
          <div className="space-y-3">
            {saved.map((sheet) => (
              <div key={sheet.id} className="rounded-2xl border border-slate-200 p-4 text-sm">
                <p className="font-semibold text-slate-900">{sheet.child_name}</p>
                <p className="text-slate-600">
                  {[sheet.gender, sheet.age_band ? `${sheet.age_band} years` : '', sheet.class_name, sheet.assessor_name]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p className="text-slate-500">
                  {sheet.period_start || '—'} to {sheet.period_end || '—'} · {(sheet.scores || []).length} scored items
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No daycare result sheets yet.</p>
        )}
      </Card>
    </div>
  );
};

export default DaycareAssessmentSheet;
