const Joi = require('joi');

const registerValidation = Joi.object({
  name: Joi.string().min(2).max(50).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
  role: Joi.string().valid('user', 'admin').default('user')
});

const loginValidation = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required()
});

const refreshTokenValidation = Joi.object({
  refreshToken: Joi.string().required()
});

module.exports = {
  registerValidation,
  loginValidation,
  refreshTokenValidation
};