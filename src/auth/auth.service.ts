import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../users/user.entity';
import { Task } from '../tasks/task.entity';
import { LoginDto, RegisterDto } from './dto/auth.dto';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private users: Repository<User>,
    private jwt: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    const exists = await this.users.findOneBy({ email: dto.email });
    if (exists) throw new ConflictException('Email đã được sử dụng');

    const user = this.users.create({
      email: dto.email,
      fullName: dto.fullName,
      password: await bcrypt.hash(dto.password, 10),
    });
    await this.users.save(user);

    return { id: user.id, email: user.email, fullName: user.fullName };
  }

  async login(dto: LoginDto) {
    const user = await this.users.findOneBy({ email: dto.email });
    if (!user || !(await bcrypt.compare(dto.password, user.password))) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }
    const accessToken = this.jwt.sign({ sub: user.id, email: user.email });
    return { accessToken };
  }

  async deleteAccount(userId: number, password: string) {
    const user = await this.users.findOneBy({ id: userId });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      // Dùng 403 (không dùng 401) để giao diện không tưởng là hết phiên đăng nhập
      throw new ForbiddenException('Mật khẩu không đúng');
    }
    // Xóa công việc trước rồi mới xóa tài khoản, làm trong một giao dịch
    await this.users.manager.transaction(async (m) => {
      await m
        .createQueryBuilder()
        .delete()
        .from(Task)
        .where('userId = :id', { id: userId })
        .execute();
      await m.delete(User, { id: userId });
    });
    return { message: 'Đã xóa tài khoản' };
  }
}