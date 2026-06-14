# PR-14: nocoDB staff ops plane — staff.rinx.win (IP-restricted ALB → ECS Fargate)

locals {
  staff_name_prefix = "${var.project}-${var.environment}-staff"
  nocodb_image      = "nocodb/nocodb:${var.nocodb_image_tag}"
}

data "aws_secretsmanager_secret" "nocodb" {
  name = var.nocodb_secret_name
}

data "aws_secretsmanager_secret_version" "nocodb" {
  secret_id = data.aws_secretsmanager_secret.nocodb.id
}

locals {
  nocodb_secret = jsondecode(data.aws_secretsmanager_secret_version.nocodb.secret_string)
  nocodb_db_url = "pg://${local.nocodb_secret.host}:5432?u=${urlencode(local.nocodb_secret.username)}&p=${urlencode(local.nocodb_secret.password)}&d=${urlencode(local.nocodb_secret.dbname)}&ssl=true"
}

resource "aws_security_group" "staff_alb" {
  count       = var.enable_nocodb ? 1 : 0
  name        = "${local.staff_name_prefix}-alb-sg"
  description = "HTTPS to nocoDB staff ALB (allowlisted CIDRs)"
  vpc_id      = var.vpc_id

  dynamic "ingress" {
    for_each = var.staff_allowed_cidrs
    content {
      description = "HTTPS staff allowlist"
      from_port   = 443
      to_port     = 443
      protocol    = "tcp"
      cidr_blocks = [ingress.value]
    }
  }

  ingress {
    description = "HTTP redirect"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = var.staff_allowed_cidrs
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = merge(var.tags, { Name = "${local.staff_name_prefix}-alb-sg" })
}

resource "aws_security_group_rule" "staff_nocodb_from_alb" {
  count                    = var.enable_nocodb ? 1 : 0
  type                     = "ingress"
  security_group_id        = aws_security_group.ecs.id
  from_port                = 8080
  to_port                  = 8080
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.staff_alb[0].id
  description              = "nocoDB from staff ALB"
}

resource "aws_security_group_rule" "aurora_from_staff_ecs" {
  count                    = var.enable_nocodb ? 1 : 0
  type                     = "ingress"
  security_group_id        = var.aurora_security_group_id
  from_port                = 5432
  to_port                  = 5432
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.ecs.id
  description              = "PostgreSQL from nocoDB staff ECS (shared api ECS SG)"
}

resource "aws_acm_certificate" "staff" {
  count             = var.enable_nocodb ? 1 : 0
  domain_name       = var.staff_hostname
  validation_method = "DNS"

  tags = merge(var.tags, { Name = "${local.staff_name_prefix}-cert" })

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_acm_certificate_validation" "staff" {
  count           = var.enable_nocodb ? 1 : 0
  certificate_arn = aws_acm_certificate.staff[0].arn
  validation_record_fqdns = [
    for dvo in aws_acm_certificate.staff[0].domain_validation_options : dvo.resource_record_name
  ]
}

resource "aws_lb" "staff" {
  count              = var.enable_nocodb ? 1 : 0
  name               = "${local.staff_name_prefix}-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.staff_alb[0].id]
  subnets            = var.public_subnet_ids

  tags = merge(var.tags, { Name = "${local.staff_name_prefix}-alb" })
}

resource "aws_lb_target_group" "staff" {
  count       = var.enable_nocodb ? 1 : 0
  name        = "${local.staff_name_prefix}-tg"
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"

  health_check {
    enabled             = true
    path                = "/"
    matcher             = "200-399"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    interval            = 30
    timeout             = 10
  }

  tags = var.tags
}

resource "aws_lb_listener" "staff_https" {
  count             = var.enable_nocodb ? 1 : 0
  load_balancer_arn = aws_lb.staff[0].arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.staff[0].certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.staff[0].arn
  }
}

resource "aws_lb_listener" "staff_http_redirect" {
  count             = var.enable_nocodb ? 1 : 0
  load_balancer_arn = aws_lb.staff[0].arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_cloudwatch_log_group" "nocodb" {
  count             = var.enable_nocodb ? 1 : 0
  name              = "/ecs/${local.staff_name_prefix}-nocodb"
  retention_in_days = 14
  tags              = var.tags
}

resource "aws_iam_role" "staff_ecs_execution" {
  count = var.enable_nocodb ? 1 : 0
  name  = "${local.staff_name_prefix}-ecs-execution"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  tags = var.tags
}

resource "aws_iam_role_policy_attachment" "staff_ecs_execution" {
  count      = var.enable_nocodb ? 1 : 0
  role       = aws_iam_role.staff_ecs_execution[0].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "staff_ecs_secrets" {
  count = var.enable_nocodb ? 1 : 0
  name  = "${local.staff_name_prefix}-secrets"
  role  = aws_iam_role.staff_ecs_execution[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = [data.aws_secretsmanager_secret.nocodb.arn]
    }]
  })
}

resource "aws_iam_role_policy" "staff_ecs_logs" {
  count = var.enable_nocodb ? 1 : 0
  name  = "${local.staff_name_prefix}-logs"
  role  = aws_iam_role.staff_ecs_execution[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents",
        "logs:DescribeLogGroups",
        "logs:DescribeLogStreams"
      ]
      Resource = "*"
    }]
  })
}

resource "aws_ecs_task_definition" "nocodb" {
  count                    = var.enable_nocodb ? 1 : 0
  family                   = "${local.staff_name_prefix}-nocodb"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.nocodb_task_cpu
  memory                   = var.nocodb_task_memory
  execution_role_arn       = aws_iam_role.ecs_execution.arn

  container_definitions = jsonencode([{
    name      = "nocodb"
    image     = local.nocodb_image
    essential = true
    portMappings = [{
      containerPort = 8080
      hostPort      = 8080
      protocol      = "tcp"
    }]
    environment = [
      { name = "NC_DB", value = local.nocodb_db_url },
      { name = "NC_PUBLIC_URL", value = "https://${var.staff_hostname}" },
      { name = "NC_AUTH_JWT_SECRET", value = var.nocodb_jwt_secret },
      { name = "NC_DISABLE_TELE", value = "true" },
      { name = "NODE_TLS_REJECT_UNAUTHORIZED", value = "0" }
    ]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.nocodb[0].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "ecs"
        awslogs-create-group  = "true"
      }
    }
  }])

  tags = var.tags
}

resource "aws_ecs_service" "nocodb" {
  count           = var.enable_nocodb ? 1 : 0
  name            = "${local.staff_name_prefix}-nocodb"
  cluster         = aws_ecs_cluster.api.id
  task_definition = aws_ecs_task_definition.nocodb[0].arn
  desired_count   = var.nocodb_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = var.public_subnet_ids
    security_groups  = [aws_security_group.ecs.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.staff[0].arn
    container_name   = "nocodb"
    container_port   = 8080
  }

  depends_on = [aws_lb_listener.staff_https]

  tags = var.tags
}