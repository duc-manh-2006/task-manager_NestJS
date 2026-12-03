import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { AuthGuard } from '../src/auth/auth.guard';
import { User } from '../src/users/user.entity';
import { Task } from '../src/tasks/task.entity';
import { TasksController } from '../src/tasks/tasks.controller';
import { TasksService } from '../src/tasks/tasks.service';

describe('personal account API', () => {
  let app: INestApplication;
  let db: DataSource;
  let token: string;
  let otherToken: string;
  let userId: number;
  let otherId: number;
  const email = 'account@example.com';
  const password = 'original-password';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({ type: 'better-sqlite3', database: ':memory:', entities: [User, Task], synchronize: true }),
        TypeOrmModule.forFeature([User, Task]),
        JwtModule.register({ global: true, secret: 'account-test-only', signOptions: { expiresIn: '5m' } }),
      ],
      controllers: [AuthController, TasksController],
      providers: [AuthService, AuthGuard, TasksService],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    db = mod.get(DataSource);
  });

  beforeEach(async () => {
    await db.getRepository(Task).clear();
    await db.getRepository(User).clear();
    for (const address of [email, 'other@example.com']) {
      const registered = await request(app.getHttpServer()).post('/auth/register')
        .send({ email: address, password, fullName: 'Original name' }).expect(201);
      const login = await request(app.getHttpServer()).post('/auth/login')
        .send({ email: address, password }).expect(201);
      if (address === email) { token = login.body.accessToken; userId = registered.body.id; }
      else { otherToken = login.body.accessToken; otherId = registered.body.id; }
    }
  });

  afterAll(async () => { await app?.close(); });

  it('restores the same deleted task only for its owner and within the undo window', async () => {
    const server = app.getHttpServer();
    const fields = { title: 'Report', description: 'Draft', status: 'DOING', priority: 'HIGH', dueDate: '2026-12-10' };
    const created = await request(server).post('/tasks').auth(token, { type: 'bearer' }).send(fields).expect(201);
    const id = created.body.id;
    const path = '/tasks/' + id;
    const remove = () => request(server).delete(path).auth(token, { type: 'bearer' }).expect(200);
    const restore = (who: string) => request(server).post(path + '/restore').auth(who, { type: 'bearer' });
    await remove();
    await request(server).get('/tasks').auth(token, { type: 'bearer' }).expect(200, []);
    await restore(otherToken).expect(404);
    await restore(token).expect(201);
    await request(server).get(path).auth(token, { type: 'bearer' }).expect(200, { id, ...fields });
    await remove();
    await db.getRepository(Task).update(id, { deletedAt: new Date(Date.now() - 60_000) });
    await restore(token).expect(404);
  });

  it('requires authentication for every account route', async () => {
    await request(app.getHttpServer()).patch('/auth/me/email').send({}).expect(401);
    await request(app.getHttpServer()).post('/auth/me/avatar').expect(401);
    await request(app.getHttpServer()).delete('/auth/me/avatar').expect(401);
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    await request(app.getHttpServer()).patch('/auth/me').send({ fullName: 'Changed' }).expect(401);
    await request(app.getHttpServer()).patch('/auth/me/password').send({}).expect(401);
    await request(app.getHttpServer()).delete('/auth/me').send({ password }).expect(401);
  });

  it('returns only public fields and updates only the authenticated user name', async () => {
    const before = await request(app.getHttpServer()).get('/auth/me').auth(token, { type: 'bearer' }).expect(200);
    expect(before.body).toEqual({ id: userId, email, fullName: 'Original name', avatar: null });
    const updated = await request(app.getHttpServer()).patch('/auth/me').auth(token, { type: 'bearer' })
      .send({ fullName: '  New name  ', id: otherId, email: 'hijack@example.com', password: 'injected-password' }).expect(200);
    expect(updated.body).toEqual({ id: userId, email, fullName: 'New name', avatar: null });
    const other = await request(app.getHttpServer()).get('/auth/me').auth(otherToken, { type: 'bearer' }).expect(200);
    expect(other.body.fullName).toBe('Original name');
    await request(app.getHttpServer()).post('/auth/login').send({ email, password }).expect(201);
  });

  it('rejects blank, missing, oversized and non-string names', async () => {
    for (const fullName of ['   ', null, 123, 'a'.repeat(101), undefined]) {
      await request(app.getHttpServer()).patch('/auth/me').auth(token, { type: 'bearer' }).send({ fullName }).expect(400);
    }
  });

  it('reports wrong current password with 403 and confirmation mismatch with 400', async () => {
    const endpoint = () => request(app.getHttpServer()).patch('/auth/me/password').auth(token, { type: 'bearer' });
    await endpoint().send({ currentPassword: 'wrong-password', newPassword: 'new-password', confirmPassword: 'new-password' }).expect(403);
    await endpoint().send({ currentPassword: password, newPassword: 'new-password', confirmPassword: 'mismatch' }).expect(400);
    await request(app.getHttpServer()).get('/auth/me').auth(token, { type: 'bearer' }).expect(200);
    await request(app.getHttpServer()).post('/auth/login').send({ email, password }).expect(201);
  });

  it('rejects short or over-72-byte new passwords', async () => {
    for (const newPassword of ['short', '\u1ea5'.repeat(24) + 'A', 'a'.repeat(73)]) {
      await request(app.getHttpServer()).patch('/auth/me/password').auth(token, { type: 'bearer' })
        .send({ currentPassword: password, newPassword, confirmPassword: newPassword }).expect(400);
    }
  });

  it('saves a profile and password concurrently without overwriting either', async () => {
    await Promise.all([
      request(app.getHttpServer()).patch('/auth/me').auth(token, { type: 'bearer' }).send({ fullName: 'Updated name' }).expect(200),
      request(app.getHttpServer()).patch('/auth/me/password').auth(token, { type: 'bearer' })
        .send({ currentPassword: password, newPassword: 'new-password', confirmPassword: 'new-password' }).expect(200),
    ]);
    const profile = await request(app.getHttpServer()).get('/auth/me').auth(token, { type: 'bearer' }).expect(200);
    expect(profile.body.fullName).toBe('Updated name');
    expect(profile.body.password).toBeUndefined();
    await request(app.getHttpServer()).post('/auth/login').send({ email, password }).expect(401);
    await request(app.getHttpServer()).post('/auth/login').send({ email, password: 'new-password' }).expect(201);
    await request(app.getHttpServer()).post('/auth/login').send({ email: 'other@example.com', password }).expect(201);
  });

  it('changes the normalized email and preserves the user identity and tasks', async () => {
    await db.getRepository(Task).save({ title: 'Preserved task', user: { id: userId } });
    const changed = await request(app.getHttpServer()).patch('/auth/me/email').auth(token, { type: 'bearer' })
      .send({ email: ' New@Example.com ', currentPassword: password }).expect(200);
    expect(changed.body.email).toBe('new@example.com');
    expect(changed.body.accessToken).toEqual(expect.any(String));
    await request(app.getHttpServer()).post('/auth/login').send({ email, password }).expect(401);
    await request(app.getHttpServer()).post('/auth/login').send({ email: 'new@example.com', password }).expect(201);
    const profile = await request(app.getHttpServer()).get('/auth/me').auth(changed.body.accessToken, { type: 'bearer' }).expect(200);
    expect(profile.body).toMatchObject({ id: userId, email: 'new@example.com' });
    expect(await db.getRepository(Task).count({ where: { user: { id: userId } } })).toBe(1);
    expect(await db.getRepository(User).findOneBy({ id: otherId })).toMatchObject({ email: 'other@example.com' });
  });

  it('rejects wrong password, duplicate email and malformed email without changing the account', async () => {
    const endpoint = () => request(app.getHttpServer()).patch('/auth/me/email').auth(token, { type: 'bearer' });
    await endpoint().send({ email: 'new@example.com', currentPassword: 'wrong-password' }).expect(403);
    await endpoint().send({ email: ' OTHER@EXAMPLE.COM ', currentPassword: password }).expect(409);
    for (const invalid of ['not-an-email', null, '']) {
      await endpoint().send({ email: invalid, currentPassword: password }).expect(400);
    }
    expect(await db.getRepository(User).findOneBy({ id: userId })).toMatchObject({ email });
  });

  it('allows only one account to claim an email concurrently', async () => {
    const replies = await Promise.all([token, otherToken].map((authToken) =>
      request(app.getHttpServer()).patch('/auth/me/email').auth(authToken, { type: 'bearer' })
        .send({ email: 'same@example.com', currentPassword: password }),
    ));
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJ9kAAAAASUVORK5CYII=', 'base64');

  it('persists and removes an avatar only on the authenticated account', async () => {
    const uploaded = await request(app.getHttpServer()).post('/auth/me/avatar').auth(token, { type: 'bearer' })
      .attach('avatar', png, { filename: 'avatar.png', contentType: 'image/png' }).expect(201);
    expect(uploaded.body.avatar).toBe('data:image/png;base64,' + png.toString('base64'));
    const profile = await request(app.getHttpServer()).get('/auth/me').auth(token, { type: 'bearer' }).expect(200);
    expect(profile.body.avatar).toBe(uploaded.body.avatar);
    expect(await db.getRepository(User).findOneBy({ id: otherId })).toMatchObject({ avatar: null });
    await request(app.getHttpServer()).delete('/auth/me/avatar').auth(token, { type: 'bearer' }).expect(200, { avatar: null });
    expect(await db.getRepository(User).findOneBy({ id: userId })).toMatchObject({ avatar: null });
  });

  it('rejects missing, fake, SVG and oversized avatar uploads', async () => {
    const endpoint = () => request(app.getHttpServer()).post('/auth/me/avatar').auth(token, { type: 'bearer' });
    await endpoint().expect(400);
    await endpoint().attach('avatar', Buffer.from('not an image'), { filename: 'fake.png', contentType: 'image/png' }).expect(400);
    await endpoint().attach('avatar', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), { filename: 'image.svg', contentType: 'image/svg+xml' }).expect(400);
    await endpoint().attach('avatar', Buffer.alloc(256 * 1024 + 1), { filename: 'huge.jpg', contentType: 'image/jpeg' }).expect(413);
    expect(await db.getRepository(User).findOneBy({ id: userId })).toMatchObject({ avatar: null });
  });

  it('deletes only the account and its tasks after confirming the new password', async () => {
    await db.getRepository(Task).save([
      { title: 'Own task', user: { id: userId } },
      { title: 'Other task', user: { id: otherId } },
    ]);
    await request(app.getHttpServer()).patch('/auth/me/password').auth(token, { type: 'bearer' })
      .send({ currentPassword: password, newPassword: 'new-password', confirmPassword: 'new-password' }).expect(200);
    await request(app.getHttpServer()).delete('/auth/me').auth(token, { type: 'bearer' }).send({ password }).expect(403);
    expect(await db.getRepository(Task).count()).toBe(2);
    await request(app.getHttpServer()).delete('/auth/me').auth(token, { type: 'bearer' }).send({ password: 'new-password' }).expect(200);
    expect(await db.getRepository(Task).find()).toEqual([expect.objectContaining({ title: 'Other task' })]);
    await request(app.getHttpServer()).get('/auth/me').auth(token, { type: 'bearer' }).expect(401);
    await request(app.getHttpServer()).get('/auth/me').auth(otherToken, { type: 'bearer' }).expect(200);
  });
});
