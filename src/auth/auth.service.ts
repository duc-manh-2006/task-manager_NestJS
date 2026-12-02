import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { QueryFailedError, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../users/user.entity';
import { Task } from '../tasks/task.entity';
import { ChangeEmailDto, ChangePasswordDto, LoginDto, RegisterDto, UpdateProfileDto } from './dto/auth.dto';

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

  private async requireUser(userId: number) {
    const user = await this.users.findOneBy({ id: userId });
    if (!user) throw new UnauthorizedException('Tài khoản không còn tồn tại');
    return user;
  }

  async getProfile(userId: number) {
    const { id, email, fullName, avatar } = await this.requireUser(userId);
    return { id, email, fullName, avatar };
  }

  async updateAvatar(userId: number, avatar: string | null) {
    await this.requireUser(userId);
    await this.users.update({ id: userId }, { avatar });
    return { avatar };
  }

  async changeEmail(userId: number, dto: ChangeEmailDto) {
    const user = await this.requireUser(userId);
    if (!(await bcrypt.compare(dto.currentPassword, user.password))) {
      throw new ForbiddenException('Mật khẩu hiện tại không đúng');
    }
    const existing = await this.users.findOneBy({ email: dto.email });
    if (existing && existing.id !== userId) throw new ConflictException('Email đã được sử dụng');
    try {
      const result = await this.users.update({ id: userId, password: user.password }, { email: dto.email });
      if (!result.affected) throw new ForbiddenException('Thông tin tài khoản đã thay đổi, vui lòng thử lại');
    } catch (err) {
      // Ràng buộc UNIQUE vẫn bảo vệ khi hai người đổi sang cùng một email đồng thời.
      if (err instanceof QueryFailedError && err.driverError.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        throw new ConflictException('Email đã được sử dụng');
      }
      throw err;
    }
    return {
      email: dto.email,
      accessToken: this.jwt.sign({ sub: userId, email: dto.email }),
      message: 'Đã đổi email. Hãy dùng email mới cho lần đăng nhập tiếp theo.',
    };
  }

  async updateProfile(userId: number, dto: UpdateProfileDto) {
    await this.requireUser(userId);
    // Chỉ cập nhật họ tên, tránh ghi đè mật khẩu khi hai thao tác chạy cùng lúc.
    await this.users.update({ id: userId }, { fullName: dto.fullName });
    return this.getProfile(userId);
  }

  async changePassword(userId: number, dto: ChangePasswordDto) {
    if (dto.newPassword !== dto.confirmPassword) {
      throw new BadRequestException('Xác nhận mật khẩu mới không khớp');
    }
    const user = await this.requireUser(userId);
    if (!(await bcrypt.compare(dto.currentPassword, user.password))) {
      throw new ForbiddenException('Mật khẩu hiện tại không đúng');
    }
    const password = await bcrypt.hash(dto.newPassword, 10);
    const result = await this.users.update({ id: userId, password: user.password }, { password });
    if (!result.affected) throw new ForbiddenException('Mật khẩu đã thay đổi, vui lòng thử lại');
    return { message: 'Đã đổi mật khẩu thành công' };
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
