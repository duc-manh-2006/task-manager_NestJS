import { ValidationPipe } from '@nestjs/common';
import { CreateTaskDto, FilterTaskDto, UpdateTaskDto } from './task.dto';

const pipe = new ValidationPipe({ whitelist: true, transform: true });

describe.each([
  [CreateTaskDto, 'dueDate', 'body'],
  [UpdateTaskDto, 'dueDate', 'body'],
  [FilterTaskDto, 'dueAfter', 'query'],
  [FilterTaskDto, 'dueBefore', 'query'],
] as const)('%s validates %s', (metatype, field, type) => {
  const check = (value: unknown) => pipe.transform(
    { title: 'Review', [field]: value }, { type, metatype },
  );

  it.each(['2026-99-99', '2026-02-29', '2026-04-31', '2026-00-10', '2026-01-00', '2026-1-01', '2026-01-01T12:00:00Z'])(
    'rejects invalid calendar date or format %s', async (value) => {
      await expect(check(value)).rejects.toMatchObject({ status: 400 });
    },
  );

  it.each(['2028-02-29', '2026-04-30', '2026-12-31'])(
    'accepts valid date %s', async (value) => {
      await expect(check(value)).resolves.toHaveProperty(field, value);
    },
  );
});

describe.each([CreateTaskDto, UpdateTaskDto])('%s nullable fields', (metatype) => {
  const check = (body: object) => pipe.transform(body, { type: 'body', metatype });

  it.each(['title', 'status', 'priority'])('rejects explicit null for %s with 400', async (field) => {
    await expect(check({ title: 'Review', [field]: null })).rejects.toMatchObject({ status: 400 });
  });

  it('allows omitted optional fields', async () => {
    await expect(check({ title: 'Review' })).resolves.toHaveProperty('title', 'Review');
  });

  it('allows clearing description and dueDate', async () => {
    await expect(check({ title: 'Review', description: null, dueDate: null })).resolves.toMatchObject({
      description: null, dueDate: null,
    });
  });
});

it('allows a partial update without a title', async () => {
  await expect(pipe.transform({ status: 'DONE' }, { type: 'body', metatype: UpdateTaskDto }))
    .resolves.toMatchObject({ status: 'DONE' });
});
