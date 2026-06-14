# Staging: api.rinx.win → ALB → ECS Fargate rinx-targeting-api (Aurora via RDS Data API)

terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
  # Uncomment after global bootstrap:
  # backend "s3" {
  #   bucket         = "rinx-terraform-state-100002491542"
  #   key            = "staging/terraform.tfstate"
  #   region         = "us-east-1"
  #   dynamodb_table = "rinx-terraform-lock"
  #   encrypt        = true
  # }
}

provider "aws" {
  region = var.region
}

data "aws_caller_identity" "current" {}

data "aws_secretsmanager_secret" "staff_api_key" {
  count = var.staff_api_key_secret_id != "" ? 1 : 0
  name  = var.staff_api_key_secret_id
}

data "aws_secretsmanager_secret" "anedot_webhook" {
  count = var.anedot_webhook_secret_id != "" ? 1 : 0
  name  = var.anedot_webhook_secret_id
}

locals {
  name_prefix = "${var.project}-${var.environment}"
  image_uri   = "${aws_ecr_repository.targeting_api.repository_url}:${var.image_tag}"
}

# --- Container registry ---

resource "aws_ecr_repository" "targeting_api" {
  name                 = var.ecr_repository_name
  image_tag_mutability = "MUTABLE"
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = var.tags
}

resource "aws_ecr_lifecycle_policy" "targeting_api" {
  repository = aws_ecr_repository.targeting_api.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep last 10 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 10
      }
      action = { type = "expire" }
    }]
  })
}

# --- TLS (ACM) — validate via Cloudflare DNS before HTTPS listener ---

resource "aws_acm_certificate" "api" {
  domain_name       = var.api_hostname
  validation_method = "DNS"

  tags = merge(var.tags, { Name = "${local.name_prefix}-api-cert" })

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_acm_certificate_validation" "api" {
  certificate_arn = aws_acm_certificate.api.arn
  validation_record_fqdns = [
    for dvo in aws_acm_certificate.api.domain_validation_options : dvo.resource_record_name
  ]
}

# --- Security groups ---

resource "aws_security_group" "alb" {
  name        = "${local.name_prefix}-api-alb-sg"
  description = "Public HTTPS to targeting API ALB"
  vpc_id      = var.vpc_id

  ingress {
    description = "HTTPS from internet (Cloudflare origin)"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTP redirect"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = merge(var.tags, { Name = "${local.name_prefix}-api-alb-sg" })
}

resource "aws_security_group" "ecs" {
  name        = "${local.name_prefix}-api-ecs-sg"
  description = "ECS tasks - port 8000 from ALB only"
  vpc_id      = var.vpc_id

  ingress {
    description     = "FastAPI from ALB"
    from_port       = 8000
    to_port         = 8000
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = merge(var.tags, { Name = "${local.name_prefix}-api-ecs-sg" })

  lifecycle {
    ignore_changes = [ingress]
  }
}

# --- ALB ---

resource "aws_lb" "api" {
  name               = "${local.name_prefix}-api-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = var.public_subnet_ids
  idle_timeout       = 120

  tags = merge(var.tags, { Name = "${local.name_prefix}-api-alb" })
}

resource "aws_lb_target_group" "api" {
  name        = "${local.name_prefix}-api-tg"
  port        = 8000
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"

  health_check {
    enabled             = true
    path                = "/v1/health"
    matcher             = "200"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    interval            = 30
    timeout             = 10
  }

  tags = var.tags
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.api.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.api.certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

resource "aws_lb_listener" "http_redirect" {
  load_balancer_arn = aws_lb.api.arn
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

# --- ECS ---

resource "aws_cloudwatch_log_group" "targeting_api" {
  name              = "/ecs/${local.name_prefix}-targeting-api"
  retention_in_days = 14
  tags              = var.tags
}

resource "aws_ecs_cluster" "api" {
  name = "${local.name_prefix}-cluster"
  tags = var.tags
}

resource "aws_iam_role" "ecs_execution" {
  name = "${local.name_prefix}-ecs-execution"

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

resource "aws_iam_role_policy_attachment" "ecs_execution" {
  role       = aws_iam_role.ecs_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "ecs_execution_staff_api_key" {
  count = var.staff_api_key_secret_id != "" ? 1 : 0
  name  = "${local.name_prefix}-staff-api-key-secret"
  role  = aws_iam_role.ecs_execution.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = [data.aws_secretsmanager_secret.staff_api_key[0].arn]
    }]
  })
}

resource "aws_iam_role" "ecs_task" {
  name = "${local.name_prefix}-ecs-task"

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

resource "aws_iam_role_policy" "ecs_task_rds_data" {
  name = "${local.name_prefix}-rds-data"
  role = aws_iam_role.ecs_task.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "rds-data:ExecuteStatement",
          "rds-data:BatchExecuteStatement",
          "rds-data:BeginTransaction",
          "rds-data:CommitTransaction",
          "rds-data:RollbackTransaction"
        ]
        Resource = var.db_cluster_arn
      },
      {
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue"]
        Resource = [var.db_secret_arn]
      }
    ]
  })
}

resource "aws_iam_role_policy" "ecs_task_staff_exports_s3" {
  name = "${local.name_prefix}-staff-exports-s3"
  role = aws_iam_role.ecs_task.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = ["s3:PutObject", "s3:GetObject"]
      Resource = "arn:aws:s3:::rinx-s3-nc-vote-data-bucket-1/staff-exports/*"
    }]
  })
}

resource "aws_iam_role_policy" "ecs_task_anedot_webhook_secret" {
  count = var.anedot_webhook_secret_id != "" ? 1 : 0
  name  = "${local.name_prefix}-anedot-webhook-secret"
  role  = aws_iam_role.ecs_task.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = [data.aws_secretsmanager_secret.anedot_webhook[0].arn]
    }]
  })
}

resource "aws_ecs_task_definition" "targeting_api" {
  family                   = "${local.name_prefix}-targeting-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([{
    name      = "targeting-api"
    image     = local.image_uri
    essential = true
    portMappings = [{
      containerPort = 8000
      hostPort      = 8000
      protocol      = "tcp"
    }]
    environment = [
      { name = "RINX_FEATURE_SOURCE", value = "aurora" },
      { name = "RINX_DB_CLUSTER_ARN", value = var.db_cluster_arn },
      { name = "RINX_DB_SECRET_ARN", value = var.db_secret_arn },
      { name = "RINX_DB_NAME", value = var.db_name },
      { name = "RINX_SOURCE_STATE", value = var.source_state },
      { name = "AWS_REGION", value = var.region },
      { name = "RINX_ANEDOT_WEBHOOK_SECRET_ID", value = var.anedot_webhook_secret_id }
    ]
    secrets = var.staff_api_key_secret_id != "" ? [
      {
        name      = "RINX_STAFF_API_KEY"
        valueFrom = "${data.aws_secretsmanager_secret.staff_api_key[0].arn}:apiKey::"
      }
    ] : []
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.targeting_api.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "ecs"
      }
    }
    healthCheck = {
      command     = ["CMD-SHELL", "python -c \"import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/v1/health')\""]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 60
    }
  }])

  tags = var.tags
}

resource "aws_ecs_service" "targeting_api" {
  name            = "${local.name_prefix}-targeting-api"
  cluster         = aws_ecs_cluster.api.id
  task_definition = aws_ecs_task_definition.targeting_api.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = var.public_subnet_ids
    security_groups  = [aws_security_group.ecs.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "targeting-api"
    container_port   = 8000
  }

  depends_on = [aws_lb_listener.https]

  lifecycle {
    ignore_changes = [desired_count]
  }

  tags = var.tags
}