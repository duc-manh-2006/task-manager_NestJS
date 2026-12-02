import { Body, Controller, Delete, FileTypeValidator, Get, MaxFileSizeValidator, ParseFilePipe, Patch, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthService } from './auth.service';
import { AuthGuard } from './auth.guard';
import { ChangeEmailDto, ChangePasswordDto, DeleteAccountDto, LoginDto, RegisterDto, UpdateProfileDto } from './dto/auth.dto';

type AuthRequest = { user: { sub: number; email: string } };
type AvatarFile = { buffer: Buffer; mimetype: string; size: number };

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @UseGuards(AuthGuard)
  @Get('me')
  getMe(@Req() req: AuthRequest) {
    return this.auth.getProfile(req.user.sub);
  }

  @UseGuards(AuthGuard)
  @Patch('me')
  updateMe(@Req() req: AuthRequest, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(req.user.sub, dto);
  }

  @UseGuards(AuthGuard)
  @Patch('me/password')
  changePassword(@Req() req: AuthRequest, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(req.user.sub, dto);
  }

  @UseGuards(AuthGuard)
  @Patch('me/email')
  changeEmail(@Req() req: AuthRequest, @Body() dto: ChangeEmailDto) {
    return this.auth.changeEmail(req.user.sub, dto);
  }

  @UseGuards(AuthGuard)
  @Post('me/avatar')
  @UseInterceptors(FileInterceptor('avatar', { limits: { fileSize: 256 * 1024, files: 1, fields: 0 } }))
  uploadAvatar(@Req() req: AuthRequest, @UploadedFile(new ParseFilePipe({
    validators: [
      new MaxFileSizeValidator({ maxSize: 256 * 1024 }),
      new FileTypeValidator({ fileType: /^image\/(png|jpeg|webp)$/, overrideMimeType: true }),
    ],
  })) file: AvatarFile) {
    return this.auth.updateAvatar(req.user.sub, `data:${file.mimetype};base64,${file.buffer.toString('base64')}`);
  }

  @UseGuards(AuthGuard)
  @Delete('me/avatar')
  removeAvatar(@Req() req: AuthRequest) {
    return this.auth.updateAvatar(req.user.sub, null);
  }

  @UseGuards(AuthGuard)
  @Delete('me')
  deleteMe(@Req() req: AuthRequest, @Body() dto: DeleteAccountDto) {
    return this.auth.deleteAccount(req.user.sub, dto.password);
  }
}
