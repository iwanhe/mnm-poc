export interface AuthenticatedUser {
  sessionId: string;
  userId: string;
  username: string;
  displayName: string;
  mustChangePassword: boolean;
  roles: string[];
  buIds: string[];
}
