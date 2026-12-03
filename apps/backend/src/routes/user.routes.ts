import { Router } from 'express';
import { userController } from '../controllers/user.controller.js';
import { authenticateUser } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import { changePasswordSchema, updateProfileSchema } from '../schemas/auth.schema.js';

const router = Router();

router.get('/me', authenticateUser, userController.getMe);
router.patch('/me', authenticateUser, validateBody(updateProfileSchema), userController.updateMe);
router.post('/me/password', authenticateUser, validateBody(changePasswordSchema), userController.changePassword);
router.get('/me/sessions', authenticateUser, userController.listSessions);
router.delete('/me/sessions/:sessionId', authenticateUser, userController.revokeSession);
router.delete('/me', authenticateUser, userController.deleteMe);

export default router;
