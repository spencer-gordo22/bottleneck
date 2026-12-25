class ApiError(Exception):
    """An expected failure the client should see: 400 bad input, 403 wrong role, 404 not found."""

    def __init__(self, message, status=400, **extra):
        super().__init__(message)
        self.status = status
        self.extra = extra  # more fields for the json answer
