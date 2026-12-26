import { Link, useNavigate } from 'react-router';
import { api, Button, Card, Empty, ErrorNote, formatDateTime, Loadable, Pill, useAction, useFetch, type InterviewList, type InterviewView } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { PublicSite } from './PublicSite';

export function Interviews() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const { data, loading, error } = useFetch<InterviewList>('/admin/interviews');
  const action = useAction();
  const mine = data?.interviews.find((interview) => interview.userId === me.userId && interview.status === 'open');

  // The API gives back the interview you have not finished, so this both starts and continues.
  const begin = () => action.run(async () => {
    const interview = await api.post<InterviewView>('/admin/interviews');
    navigate(`/interview/${interview.interviewId}`);
  });

  return (
    <main className="page">
      <h1>Tell us what success looks like</h1>
      <div className="prose stack">
        <p>Start by looking around <PublicSite>the first version of the public site</PublicSite>. Then an AI interviewer asks what you want the site to achieve, how you would change it, and where more data should come from. It asks one question at a time.</p>
        <p>Every answer is saved as you go, so you can stop and come back on any device. Only the people who run this site can read the interview. The people they invite to look at a workspace cannot.</p>
      </div>
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
      <Loadable loading={loading} error={error}>
        <div>
          <Button variant="primary" disabled={action.busy} onClick={begin}>{mine ? 'Continue your interview' : 'Start the interview'}</Button>
        </div>
        <Card title="Interviews">
          {data?.interviews.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Who</th><th>Status</th><th>Answers</th><th>Last change</th></tr></thead>
                <tbody>
                  {data.interviews.map((interview) => (
                    <tr key={interview.interviewId}>
                      <td data-label="Who"><Link to={`/interview/${interview.interviewId}`}>{interview.personName}</Link></td>
                      <td data-label="Status"><Pill tone={interview.status === 'finished' ? 'ok' : 'muted'}>{interview.status === 'finished' ? 'Finished' : 'In progress'}</Pill></td>
                      <td data-label="Answers">{interview.answers}</td>
                      <td data-label="Last change">{formatDateTime(interview.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No interviews yet.</Empty>
          )}
        </Card>
      </Loadable>
    </main>
  );
}
