#!/usr/bin/env bash
# The sign-in a preview can be given, so a reviewer can open the links on a pull request and
# get in. scripts/seed-preview-login.sh creates it; scripts/lib/pr-comment.sh names it.
#
# THE PASSWORD IS NOT IN THE REPOSITORY, which is public. It comes from PREVIEW_LOGIN_PASSWORD in the environment (in CircleCI: a project environment
# variable; README, "One-time setup in CircleCI"). It is never printed and never written on a
# pull request. With no password set, a preview gets no shared sign-in at all, and one it was
# given before is taken away.
# NEVER use it for production. The seed script refuses any stage that is not pr-<number>.
PREVIEW_LOGIN_EMAIL="preview-admin@nanoos.example"
PREVIEW_LOGIN_PASSWORD="${PREVIEW_LOGIN_PASSWORD:-}"
PREVIEW_LOGIN_NAME="Preview Admin"
